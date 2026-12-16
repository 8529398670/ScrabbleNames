// The My boards screen: the boards this account saved, and for an admin,
// everyone's to look at.
const SavedBoards = {
  ready: false,
  everyone: false,

  async init( me ) {
    Dom.show( Dom.get( "saved-boards" ) , true );
    this.ready = true;
    Pager.sortable( "saved-boards-table" , () => this.refresh() );
    Pager.search( "saved-boards-table" , "saved-boards-search" , () => this.refresh() );
    if ( App.isAdmin( me ) ) {
      Dom.show( Dom.get( "saved-boards-everyone-field" ) , true );
      Dom.get( "saved-boards-everyone" ).addEventListener( "change" , ( event ) => this.onEveryone( event.target.checked ) );
    }
    await this.refresh();
  },

  async onEveryone( on ) {
    this.everyone = on;
    Dom.show( Dom.get( "saved-boards-owner-column" ) , on );
    // Your own list has no owner to sort by.
    if ( Pager.sortOf( "saved-boards-table" ).sort === "user_name" ) Pager.clearSort( "saved-boards-table" );
    await this.refresh();
  },

  async refresh() {
    if ( !this.ready ) return;
    const params = Pager.params( "saved-boards-table" );
    const fetchPage = ( offset ) => this.everyone ? Api.allBoards( offset , params ) : Api.boards( offset , params );
    await Pager.load( "saved-boards-table" , "boards" , fetchPage , ( row ) => this.renderRow( row ) );
  },

  nameCell( row ) {
    if ( this.everyone || document.documentElement.hasAttribute( "data-view-only" ) ) return Dom.el( "span" , { text: row.name } );
    return Dom.editable( row.name , {
      label: I18n.get( "saved_boards.table_name" ),
      maxLength: 80,
      save: async ( value ) => {
        const previous = row.name;
        const renamed = await Api.renameBoard( row.id , value , previous );
        if ( renamed.name === previous ) return previous;
        row.name = renamed.name;
        Undo.record( {
          label: I18n.get( "undo.rename_board" ),
          toast: true,
          undo: async () => { await Api.renameBoard( row.id , previous , renamed.name ); await this.refresh(); },
          redo: async () => { await Api.renameBoard( row.id , renamed.name , previous ); await this.refresh(); },
        } );
        return renamed.name;
      },
    } );
  },

  renderRow( row ) {
    const mine = !this.everyone;
    const open = () => BoardMaker.open( row , mine );
    const picture = Dom.el( "button" , {
      class: "board-thumb board-thumb-row",
      attrs: { type: "button" , "data-scroll": "free" , "aria-label": I18n.get( "saved_boards.open_named" ).replace( "{name}" , () => row.name ) },
      on: { click: open },
    } );
    picture.appendChild( BoardRender.svg( row , Object.assign( {} , row.style , { points: false , margin: 15 } ) ) );
    const actions = [ Dom.el( "button" , {
      class: "btn btn-sm btn-outline-primary",
      attrs: { type: "button" , "data-scroll": "free" },
      text: I18n.get( "saved_boards.open_button" ),
      on: { click: open },
    } ) ];
    if ( mine ) {
      actions.push( Dom.el( "button" , {
        class: "btn btn-sm btn-outline-danger",
        attrs: { type: "button" , "data-write": "" },
        text: I18n.get( "saved_boards.delete_button" ),
        on: { click: () => this.remove( row ) },
      } ) );
    }
    const cells = [
      Dom.el( "td" , { children: [ picture ] } ),
      Dom.el( "td" , { class: "text-break" , children: [ this.nameCell( row ) ] } ),
      Dom.el( "td" , { text: String( row.words ) } ),
      Dom.el( "td" , { class: "text-nowrap" , children: [ Dom.when( row.created_at ) ] } ),
      Dom.el( "td" , { class: "text-nowrap" , children: [ Dom.rowActions( row.name , actions ) ] } ),
    ];
    if ( this.everyone ) cells.splice( 2 , 0 , Dom.el( "td" , { text: row.user_name || ( "#" + row.user_id ) } ) );
    Dom.get( "saved-boards-table" ).querySelector( "tbody" ).appendChild( Dom.el( "tr" , { attrs: { "data-key": "board-" + row.id } , children: cells } ) );
  },

  async remove( row ) {
    try {
      await Api.deleteBoard( row.id );
      await this.refresh();
    } catch ( error ) {
      App.showError( error.message );
      return;
    }
    Undo.record( {
      label: I18n.get( "undo.deleted_board" ),
      toast: true,
      undo: async () => { await Api.restoreBoard( row.id ); await this.refresh(); },
      redo: async () => { await Api.deleteBoard( row.id ); await this.refresh(); },
    } );
  },
};
