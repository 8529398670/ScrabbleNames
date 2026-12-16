package routes

import (
	errors "errors"
	time "time"

	fiber "github.com/gofiber/fiber/v3"

	db "github.com/8529398670/ScrabbleNames/server/db"
	logs "github.com/8529398670/ScrabbleNames/server/logs"
	models "github.com/8529398670/ScrabbleNames/server/models"
	security "github.com/8529398670/ScrabbleNames/server/security"
)

// Saved boards: the layouts people kept. Finding them is the browser's work;
// what makes one valid is in models/saved_board.go. Everyone has their own, and
// someone else's answers 404. Admins can list everyone's, and change none.

type boardIDPath struct {
	BoardID string `json:"board_id" path:"board_id" jsonschema_description:"The board's id, from GET /api/boards (boards_list over MCP)."`
}

type boardRow struct {
	ID         string                  `json:"id"`
	Name       string                  `json:"name"`
	Words      int                     `json:"words" jsonschema_description:"How many words are on it."`
	Placements []models.BoardPlacement `json:"placements"`
	Style      models.BoardStyle       `json:"style"`
	CreatedAt  time.Time               `json:"created_at"`
	UpdatedAt  time.Time               `json:"updated_at"`
}

func ( boardRow ) APIName() ( name string ) { name = "SavedBoard"; return }

func newBoardRow( board *models.SavedBoard ) ( row boardRow ) {
	row = boardRow{
		ID:         board.ID,
		Name:       board.Name,
		Words:      len( board.Placements ),
		Placements: board.Placements,
		Style:      board.Style,
		CreatedAt:  board.CreatedAt,
		UpdatedAt:  board.UpdatedAt,
	}
	return
}

// myBoard is the signed-in account's own, not deleted. Anything else is the
// same 404, which does not say whether the id exists.
func ( handlers *Handlers ) myBoard( c fiber.Ctx , board_id string ) ( board *models.SavedBoard , err error ) {
	board , get_err := models.GetBoard( handlers.store( c ) , board_id )
	if get_err != nil || board.Deleted() || board.UserID != security.UserFrom( c ).ID {
		board , err = nil , refuse( fiber.StatusNotFound , "no such board" )
	}
	return
}

// boardRefusal words what the model refused.
func boardRefusal( cause error ) ( err error ) {
	var conflict_err *models.RenameConflictError
	switch {
	case errors.As( cause , &conflict_err ):
		err = refuse( fiber.StatusConflict , conflict_err.Error() , fiber.Map{ "name": conflict_err.Current } )
	case errors.Is( cause , models.ErrBoardLimit ):
		err = refuse( fiber.StatusConflict , cause.Error() )
	case errors.Is( cause , models.ErrBadBoard ) || errors.Is( cause , models.ErrBadBoardName ) || errors.Is( cause , models.ErrBadBoardStyle ):
		err = refuse( fiber.StatusBadRequest , cause.Error() )
	case errors.Is( cause , db.ErrNotFound ):
		err = refuse( fiber.StatusNotFound , "no such board" )
	default:
		err = cause
	}
	return
}

type listMyBoardsRequest struct {
	Page
	Q    string `json:"q,omitempty" query:"q" jsonschema_description:"Keep boards whose name contains this, in any case."`
	Sort string `json:"sort,omitempty" query:"sort" jsonschema:"enum=name,enum=words,enum=created_at" jsonschema_description:"Field to sort the whole list by. Rows without it go last."`
	Direction
}

type boardsReply struct {
	Boards []boardRow `json:"boards"`
	Paged
}

// @route("GET /api/boards", summary="List your saved boards",
//     tag="Boards",
//     description="Your saved boards, a page at a time, newest first. next is the offset of the following "
//         "page, or null on the last one.",
//     mcp="boards_list", read_only=True,
// )
func ( handlers *Handlers ) listMyBoards( c fiber.Ctx , in *listMyBoardsRequest ) ( reply *boardsReply , err error ) {
	boards , err := models.ListBoards( handlers.store( c ) , security.UserFrom( c ).ID )
	if err != nil { return }
	rows := []boardRow{}
	for _ , board := range boards { rows = append( rows , newBoardRow( board ) ) }
	reply = &boardsReply{}
	reply.Boards , reply.Paged = sortedPage( matchRows( rows , in.Q , "name" ) , in.Sort , in.Direction , in.Page )
	return
}

type listAllBoardsRequest struct {
	Page
	Q    string `json:"q,omitempty" query:"q" jsonschema_description:"Keep boards whose name or owner contains this, in any case."`
	Sort string `json:"sort,omitempty" query:"sort" jsonschema:"enum=name,enum=user_name,enum=words,enum=created_at" jsonschema_description:"Field to sort the whole list by. Rows without it go last."`
	Direction
}

type anyBoardRow struct {
	boardRow
	UserID   uint64 `json:"user_id"`
	UserName string `json:"user_name"`
}

type allBoardsReply struct {
	Boards []anyBoardRow `json:"boards"`
	Paged
}

// @route("GET /api/admin/boards", summary="List everyone's saved boards",
//     tag="Boards", role=ADMIN,
//     description="Every account's saved boards, a page at a time, with whose each one is (user_id, "
//         "user_name). next is the offset of the following page, or null on the last one.",
//     mcp="admin_list_boards", read_only=True,
// )
func ( handlers *Handlers ) listAllBoards( c fiber.Ctx , in *listAllBoardsRequest ) ( reply *allBoardsReply , err error ) {
	boards , err := models.ListBoards( handlers.store( c ) , 0 )
	if err != nil { return }
	users , err := models.ListUsers( handlers.store( c ) )
	if err != nil { return }
	names := map[ uint64 ]string{}
	for _ , user := range users { names[ user.ID ] = user.DisplayName }
	rows := []anyBoardRow{}
	for _ , board := range boards {
		rows = append( rows , anyBoardRow{ boardRow: newBoardRow( board ) , UserID: board.UserID , UserName: names[ board.UserID ] } )
	}
	reply = &allBoardsReply{}
	reply.Boards , reply.Paged = sortedPage( matchRows( rows , in.Q , "name" , "user_name" ) , in.Sort , in.Direction , in.Page )
	return
}

type boardBody struct {
	Placements []models.BoardPlacement `json:"placements" jsonschema:"minItems=2,maxItems=30" jsonschema_description:"Every word and where it goes. The words must all join, agree where they cross, and leave no run of touching letters that is not one of them."`
	Style      models.BoardStyle       `json:"style"`
}

type createBoardRequest struct {
	Name string `json:"name" jsonschema_description:"1 to 80 characters."`
	boardBody
}

// @route("POST /api/boards", summary="Save a board",
//     tag="Boards", status=201, errors=(409,),
//     description="Keep a board in your account. One that breaks the rules is a 400, and a 409 (board_limit) "
//         "means you already have 500.",
//     reply_description="Created",
//     mcp="boards_save",
// )
func ( handlers *Handlers ) createBoard( c fiber.Ctx , in *createBoardRequest ) ( reply *boardRow , err error ) {
	board , create_err := models.CreateBoard( handlers.store( c ) , security.UserFrom( c ).ID , in.Name , in.Placements , in.Style )
	if create_err != nil {
		err = boardRefusal( create_err )
		return
	}
	handlers.audit( c , logs.KindAdmin , "board saved" , fiber.Map{ "board_id": board.ID } )
	row := newBoardRow( board )
	reply = &row
	return
}

// @route("GET /api/boards/{board_id}", summary="One of your saved boards",
//     tag="Boards",
//     description="One board: its name, where every word goes and how it is drawn.",
//     mcp="boards_get", read_only=True,
// )
func ( handlers *Handlers ) getMyBoard( c fiber.Ctx , in *boardIDPath ) ( reply *boardRow , err error ) {
	board , err := handlers.myBoard( c , in.BoardID )
	if err != nil { return }
	row := newBoardRow( board )
	reply = &row
	return
}

type renameBoardRequest struct {
	boardIDPath
	Name   string  `json:"name" jsonschema_description:"1 to 80 characters."`
	Expect *string `json:"expect,omitempty" jsonschema_description:"The name you think it has. Answers 409 if it has another."`
}

// @route("POST /api/boards/{board_id}/rename", summary="Rename a saved board",
//     tag="Boards", errors=(409,),
//     description="expect, when given, is the name you think it has now; a rename made meanwhile is refused "
//         "with the current name.",
//     mcp="boards_rename",
// )
func ( handlers *Handlers ) renameBoard( c fiber.Ctx , in *renameBoardRequest ) ( reply *boardRow , err error ) {
	board , err := handlers.myBoard( c , in.BoardID )
	if err != nil { return }
	renamed , rename_err := models.RenameBoard( handlers.store( c ) , board.ID , in.Name , in.Expect )
	if rename_err != nil {
		err = boardRefusal( rename_err )
		return
	}
	handlers.audit( c , logs.KindAdmin , "board renamed" , fiber.Map{ "board_id": board.ID } )
	row := newBoardRow( renamed )
	reply = &row
	return
}

type updateBoardRequest struct {
	boardIDPath
	boardBody
}

// @route("POST /api/boards/{board_id}/update", summary="Change a saved board",
//     tag="Boards",
//     description="Replace its layout and how it is drawn. Send both, whole.",
//     mcp="boards_update",
// )
func ( handlers *Handlers ) updateBoard( c fiber.Ctx , in *updateBoardRequest ) ( reply *boardRow , err error ) {
	board , err := handlers.myBoard( c , in.BoardID )
	if err != nil { return }
	updated , update_err := models.UpdateBoard( handlers.store( c ) , board.ID , in.Placements , in.Style )
	if update_err != nil {
		err = boardRefusal( update_err )
		return
	}
	handlers.audit( c , logs.KindAdmin , "board changed" , fiber.Map{ "board_id": board.ID } )
	row := newBoardRow( updated )
	reply = &row
	return
}

// @route("POST /api/boards/{board_id}/delete", summary="Delete a saved board",
//     bulk=True,
//     tag="Boards",
//     description="It can be restored for ten minutes; after that it is gone.",
//     mcp_note="boards_restore brings it back.",
//     mcp="boards_delete", destructive=True,
// )
func ( handlers *Handlers ) deleteBoard( c fiber.Ctx , in *boardIDPath ) ( reply *okReply , err error ) {
	board , err := handlers.myBoard( c , in.BoardID )
	if err != nil { return }
	if delete_err := models.DeleteBoard( handlers.store( c ) , board.ID , security.UserFrom( c ).ID ); delete_err != nil {
		err = boardRefusal( delete_err )
		return
	}
	handlers.audit( c , logs.KindAdmin , "board deleted" , fiber.Map{ "board_id": board.ID } )
	reply = &okReply{ Ok: true }
	return
}

// @route("POST /api/boards/{board_id}/restore", summary="Restore a deleted board",
//     bulk=True,
//     tag="Boards", errors=(409,),
//     description="Bring back a board you deleted in the last ten minutes.",
//     mcp="boards_restore",
// )
func ( handlers *Handlers ) restoreBoard( c fiber.Ctx , in *boardIDPath ) ( reply *boardRow , err error ) {
	user := security.UserFrom( c )
	existing , get_err := models.GetBoard( handlers.store( c ) , in.BoardID )
	if get_err != nil || existing.UserID != user.ID {
		err = refuse( fiber.StatusNotFound , models.ErrRestoreGone.Error() )
		return
	}
	board , restore_err := models.RestoreBoard( handlers.store( c ) , in.BoardID , user.ID )
	if errors.Is( restore_err , models.ErrBoardLimit ) {
		err = boardRefusal( restore_err )
		return
	}
	if restore_err != nil {
		err = restoreRefusal( restore_err )
		return
	}
	handlers.audit( c , logs.KindAdmin , "board restored" , fiber.Map{ "board_id": board.ID } )
	row := newBoardRow( board )
	reply = &row
	return
}
