package models

import (
	errors "errors"
	regexp "regexp"
	sort "sort"
	strings "strings"
	time "time"
	unicode "unicode"
	utf8 "unicode/utf8"

	db "github.com/8529398670/ScrabbleNames/server/db"
	encryption "github.com/8529398670/ScrabbleNames/server/encryption"
)

// Saved boards. The browser finds the boards (static/js/board_solver.js); this
// keeps the ones somebody chose. A board is its placements: which word goes
// where, across or down. The letters on the squares follow from them.
//
// What is stored is checked to be a real board, by the same rules the browser
// searches with: every word once, letters that agree where words cross, one
// connected group, and no run of touching letters that is not a placed word.

const (
	BoardNameMax   = 80
	BoardWordsMin  = 2
	BoardWordsMax  = 30
	BoardWordMax   = 30
	BoardsPerUser  = 500
	boardMarginMax = 300
)

var (
	ErrBadBoardName  = errors.New( "a board's name must be 1-80 characters" )
	ErrBadBoard      = errors.New( "that is not a board: 2-30 different words in capital letters, each 2-30 long, all joined, and every run of touching letters one of the words" )
	ErrBadBoardStyle = errors.New( "colors must be #rrggbb (background may be empty for transparent) and margin 0-300" )
	ErrBoardLimit    = errors.New( "board_limit" )
)

var boardColor = regexp.MustCompile( `^#[0-9a-f]{6}$` )

type BoardPlacement struct {
	Word string `json:"word" jsonschema_description:"In capital letters."`
	Row  int    `json:"row" jsonschema:"minimum=0" jsonschema_description:"The first letter's row, from 0 at the top."`
	Col  int    `json:"col" jsonschema:"minimum=0" jsonschema_description:"The first letter's column, from 0 at the left."`
	Down bool   `json:"down" jsonschema_description:"true for down, false for across."`
}

func ( BoardPlacement ) APIName() ( name string ) { name = "BoardPlacement"; return }

// BoardStyle is how a board is drawn (static/js/board_render.js).
type BoardStyle struct {
	Tile       string `json:"tile" jsonschema_description:"The tiles' color, #rrggbb."`
	Ink        string `json:"ink" jsonschema_description:"The letters' color, #rrggbb."`
	Background string `json:"background" jsonschema_description:"Behind the tiles, #rrggbb, or empty for transparent."`
	Points     bool   `json:"points" jsonschema_description:"Letter values on the tiles."`
	Grid       bool   `json:"grid" jsonschema_description:"The game board behind the tiles."`
	Margin     int    `json:"margin" jsonschema:"minimum=0,maximum=300" jsonschema_description:"Room around the board, in hundredths of a square."`
}

func ( BoardStyle ) APIName() ( name string ) { name = "BoardStyle"; return }

type SavedBoard struct {
	ID         string           `json:"id"`
	UserID     uint64           `json:"user_id"`
	Name       string           `json:"name"`
	Placements []BoardPlacement `json:"placements"`
	Style      BoardStyle       `json:"style"`
	CreatedAt  time.Time        `json:"created_at"`
	UpdatedAt  time.Time        `json:"updated_at"`
	SoftDelete
}

func init() {
	RegisterUserDataRecords( UserDataRecords{ Name: "saved_boards" , Bucket: db.BucketSavedBoards , NameMax: BoardNameMax } )
}

func cleanBoardName( name string ) ( cleaned string , err error ) {
	cleaned = strings.TrimSpace( strings.Map( func( character rune ) rune {
		if unicode.IsControl( character ) { return -1 }
		return character
	} , name ) )
	if cleaned == "" || utf8.RuneCountInString( cleaned ) > BoardNameMax { err = ErrBadBoardName }
	return
}

func cleanBoardStyle( style BoardStyle ) ( cleaned BoardStyle , err error ) {
	cleaned = style
	for _ , color := range []*string{ &cleaned.Tile , &cleaned.Ink , &cleaned.Background } {
		*color = strings.ToLower( strings.TrimSpace( *color ) )
		if color == &cleaned.Background && *color == "" { continue }
		if boardColor.MatchString( *color ) == false { err = ErrBadBoardStyle }
	}
	if cleaned.Margin < 0 || cleaned.Margin > boardMarginMax { err = ErrBadBoardStyle }
	return
}

type boardSquare struct{ row , col int }

// checkPlacements is the rules of a board, see the top of this file.
func checkPlacements( placements []BoardPlacement ) ( err error ) {
	if len( placements ) < BoardWordsMin || len( placements ) > BoardWordsMax {
		err = ErrBadBoard
		return
	}
	squares := map[ boardSquare ]rune{}
	words := map[ string ]bool{}
	// Where a word starts, by direction: every run on the board must be one.
	starts := map[ bool ]map[ boardSquare ]int{ false: {} , true: {} }
	for _ , placement := range placements {
		letters := []rune( placement.Word )
		if len( letters ) < 2 || len( letters ) > BoardWordMax || words[ placement.Word ] ||
			placement.Row < 0 || placement.Col < 0 || placement.Row > BoardWordsMax * BoardWordMax || placement.Col > BoardWordsMax * BoardWordMax {
			err = ErrBadBoard
			return
		}
		words[ placement.Word ] = true
		start := boardSquare{ placement.Row , placement.Col }
		if _ , taken := starts[ placement.Down ][ start ]; taken {
			err = ErrBadBoard
			return
		}
		starts[ placement.Down ][ start ] = len( letters )
		for index , letter := range letters {
			square := start
			if placement.Down { square.row += index } else { square.col += index }
			held , taken := squares[ square ]
			if unicode.IsUpper( letter ) == false || ( taken && held != letter ) {
				err = ErrBadBoard
				return
			}
			squares[ square ] = letter
		}
	}
	runs := 0
	for square := range squares {
		for _ , down := range []bool{ false , true } {
			step := boardSquare{ 0 , 1 }
			if down { step = boardSquare{ 1 , 0 } }
			if _ , before := squares[ boardSquare{ square.row - step.row , square.col - step.col } ]; before { continue }
			length := 0
			for at := square ; ; at = ( boardSquare{ at.row + step.row , at.col + step.col } ) {
				if _ , there := squares[ at ]; there == false { break }
				length++
			}
			if length < 2 { continue }
			runs++
			if starts[ down ][ square ] != length {
				err = ErrBadBoard
				return
			}
		}
	}
	if runs != len( placements ) || connected( squares ) == false { err = ErrBadBoard }
	return
}

func connected( squares map[ boardSquare ]rune ) ( result bool ) {
	seen := map[ boardSquare ]bool{}
	edge := []boardSquare{}
	for square := range squares {
		edge = append( edge , square )
		seen[ square ] = true
		break
	}
	for len( edge ) > 0 {
		at := edge[ len( edge ) - 1 ]
		edge = edge[ :len( edge ) - 1 ]
		for _ , next := range []boardSquare{ { at.row + 1 , at.col } , { at.row - 1 , at.col } , { at.row , at.col + 1 } , { at.row , at.col - 1 } } {
			if _ , there := squares[ next ]; there && seen[ next ] == false {
				seen[ next ] = true
				edge = append( edge , next )
			}
		}
	}
	result = len( seen ) == len( squares )
	return
}

func countBoards( tx *db.Tx , user_id uint64 ) ( count int , err error ) {
	err = tx.ForEach( db.BucketSavedBoards , func() any { return &SavedBoard{} } , func( _ []byte , item any ) bool {
		board := item.( *SavedBoard )
		if board.UserID == user_id && board.Deleted() == false { count++ }
		return true
	} )
	return
}

func CreateBoard( store *db.Store , user_id uint64 , name string , placements []BoardPlacement , style BoardStyle ) ( board *SavedBoard , err error ) {
	cleaned , err := cleanBoardName( name )
	if err != nil { return }
	look , err := cleanBoardStyle( style )
	if err != nil { return }
	if err = checkPlacements( placements ); err != nil { return }
	now := time.Now().UTC()
	made := &SavedBoard{
		ID:         encryption.GenerateURLToken( 12 ),
		UserID:     user_id,
		Name:       cleaned,
		Placements: placements,
		Style:      look,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	err = store.Write( func( tx *db.Tx ) ( write_err error ) {
		count , write_err := countBoards( tx , user_id )
		if write_err != nil { return }
		if count >= BoardsPerUser {
			write_err = ErrBoardLimit
			return
		}
		write_err = tx.Put( db.BucketSavedBoards , []byte( made.ID ) , made )
		return
	} )
	if err == nil { board = made }
	return
}

func GetBoard( store *db.Store , board_id string ) ( board *SavedBoard , err error ) {
	board = &SavedBoard{}
	if err = store.Get( db.BucketSavedBoards , []byte( board_id ) , board ); err != nil { board = nil }
	return
}

// ListBoards is newest first: every account's when user_id is 0, which no
// account has.
func ListBoards( store *db.Store , user_id uint64 ) ( boards []*SavedBoard , err error ) {
	boards = []*SavedBoard{}
	err = store.ForEach( db.BucketSavedBoards , func() any { return &SavedBoard{} } , func( _ []byte , item any ) bool {
		board := item.( *SavedBoard )
		if board.Deleted() == false && ( user_id == 0 || board.UserID == user_id ) { boards = append( boards , board ) }
		return true
	} )
	sort.SliceStable( boards , func( i int , j int ) bool { return boards[ i ].CreatedAt.After( boards[ j ].CreatedAt ) } )
	return
}

// changeBoard runs change on a board that is there, and answers it as stored.
func changeBoard( store *db.Store , board_id string , change func( board *SavedBoard ) error ) ( board *SavedBoard , err error ) {
	err = store.UpdateValue( db.BucketSavedBoards , []byte( board_id ) ,
		func() any { return &SavedBoard{} } ,
		func( item any ) ( mutate_err error ) {
			stored := item.( *SavedBoard )
			if stored.Deleted() {
				mutate_err = db.ErrNotFound
				return
			}
			if mutate_err = change( stored ); mutate_err != nil { return }
			board = stored
			return
		} )
	if err != nil { board = nil }
	return
}

// RenameBoard: expect, when not nil, is the name the caller believes is
// stored, as in RenameUser.
func RenameBoard( store *db.Store , board_id string , name string , expect *string ) ( board *SavedBoard , err error ) {
	cleaned , err := cleanBoardName( name )
	if err != nil { return }
	board , err = changeBoard( store , board_id , func( stored *SavedBoard ) ( change_err error ) {
		if expect != nil && stored.Name != *expect {
			change_err = &RenameConflictError{ Current: stored.Name }
			return
		}
		stored.Name = cleaned
		return
	} )
	return
}

// UpdateBoard replaces how a board is laid out and drawn.
func UpdateBoard( store *db.Store , board_id string , placements []BoardPlacement , style BoardStyle ) ( board *SavedBoard , err error ) {
	look , err := cleanBoardStyle( style )
	if err != nil { return }
	if err = checkPlacements( placements ); err != nil { return }
	board , err = changeBoard( store , board_id , func( stored *SavedBoard ) ( change_err error ) {
		stored.Placements = placements
		stored.Style = look
		stored.UpdatedAt = time.Now().UTC()
		return
	} )
	return
}

// DeleteBoard marks it, for the usual undo window.
func DeleteBoard( store *db.Store , board_id string , actor_id uint64 ) ( err error ) {
	_ , err = changeBoard( store , board_id , func( stored *SavedBoard ) ( change_err error ) {
		stored.markDeleted( actor_id )
		return
	} )
	return
}

func RestoreBoard( store *db.Store , board_id string , actor_id uint64 ) ( board *SavedBoard , err error ) {
	err = store.Write( func( tx *db.Tx ) ( write_err error ) {
		stored := &SavedBoard{}
		if write_err = tx.Get( db.BucketSavedBoards , []byte( board_id ) , stored ); write_err != nil { return }
		owner_id , write_err := ownerIDTx( tx )
		if write_err != nil { return }
		if write_err = stored.unmarkDeleted( actor_id , false , owner_id ); write_err != nil { return }
		count , write_err := countBoards( tx , stored.UserID )
		if write_err != nil { return }
		if count >= BoardsPerUser {
			write_err = ErrBoardLimit
			return
		}
		if write_err = tx.Put( db.BucketSavedBoards , []byte( board_id ) , stored ); write_err != nil { return }
		board = stored
		return
	} )
	if errors.Is( err , db.ErrNotFound ) { err = ErrRestoreGone }
	if err != nil { board = nil }
	return
}

// PurgeSavedBoards removes boards past their undo window, and those whose
// account has gone.
func PurgeSavedBoards( store *db.Store ) ( removed int , err error ) {
	users , err := ListUsers( store )
	if err != nil { return }
	accounts := map[ uint64 ]bool{}
	for _ , user := range users { accounts[ user.ID ] = true }
	removed , err = store.DeleteWhere( db.BucketSavedBoards , func() any { return &SavedBoard{} } , func( _ []byte , item any ) ( gone bool ) {
		board := item.( *SavedBoard )
		gone = board.deletedLongAgo() || accounts[ board.UserID ] == false
		return
	} )
	return
}
