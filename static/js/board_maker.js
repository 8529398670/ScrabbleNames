// The Board maker screen: type words, watch every board they make turn up, pick
// one, and save or download it. The search is board_solver.js, run as a Web
// Worker; the drawing is board_render.js.
//
// While a search runs, new boards only ever join the end of the list, so
// nothing moves under the reader. The list is put in the chosen order when the
// search finishes or pauses.
const BoardMaker = {
  // How many boards a search finds before it waits to be asked for more.
  batch: 5000,
  perPage: 24,
  maxWords: 30,
  maxLength: 30,

  worker: null,
  // idle, searching, paused, full (found a batch, waiting), stopped or done.
  state: "idle",
  words: [],
  boards: [],
  // The boards that pass the filter, in the order shown.
  shown: [],
  current: null,
  page: 0,
  limit: 0,
  // Whether the reader has picked a board in this search. Until then, the
  // best one is shown once the list is in order.
  picked: false,
  flipped: false,
  style: null,
  // The saved board that is open, if one is.
  saved: null,
  canSave: false,

  init( me ) {
    Dom.show( Dom.get( "board-maker" ) , true );
    // The owner's control session keeps no boards: those live in an instance.
    this.canSave = me.scope !== "c";
    this.style = Object.assign( {} , BoardRender.defaults , this.kept( "board-style" ) );
    const words = this.kept( "board-words" );
    if ( typeof words === "string" ) Dom.get( "board-words" ).value = words;

    Dom.onSubmit( Dom.get( "board-words-form" ) , async ( event ) => {
      event.preventDefault();
      this.start();
    } );
    Dom.onPress( Dom.get( "board-pause" ) , () => this.pause() );
    Dom.onPress( Dom.get( "board-resume" ) , () => this.resume() );
    Dom.onPress( Dom.get( "board-stop" ) , () => this.stop() );
    Dom.onPress( Dom.get( "board-previous" ) , () => this.step( -1 ) );
    Dom.onPress( Dom.get( "board-next" ) , () => this.step( 1 ) );
    Dom.onPress( Dom.get( "board-flip" ) , () => this.onFlip() );
    Dom.onPress( Dom.get( "board-page-previous" ) , () => this.turn( -1 ) );
    Dom.onPress( Dom.get( "board-page-next" ) , () => this.turn( 1 ) );
    Dom.get( "board-sort" ).addEventListener( "change" , () => this.arrange() );
    Dom.get( "board-fits" ).addEventListener( "change" , () => this.arrange() );
    Dom.get( "board-format" ).addEventListener( "change" , () => this.paintExport() );
    Dom.onSubmit( Dom.get( "board-export-form" ) , ( event ) => {
      event.preventDefault();
      return this.onExport();
    } );
    Dom.onSubmit( Dom.get( "board-save-form" ) , ( event ) => {
      event.preventDefault();
      return this.onSave();
    } );
    Dom.onPress( Dom.get( "board-update" ) , () => this.onUpdate() );
    this.watchStyle();
    this.paintStyle();
    this.paintExport();
    this.paintState();
    this.paintBoard();
  },

  // ---- What this browser remembers ----

  kept( key ) {
    try {
      return JSON.parse( window.localStorage.getItem( key ) );
    } catch ( error ) {
      return null;
    }
  },

  keep( key , value ) {
    try {
      window.localStorage.setItem( key , JSON.stringify( value ) );
    } catch ( error ) { /* storage blocked: it just is not remembered */ }
  },

  // ---- The words ----

  // The words as they go on tiles, what was merged, and what is wrong with the
  // list ("" for nothing).
  read( text ) {
    const words = [];
    const repeated = [];
    let problem = "";
    const refuse = ( key , word ) => {
      if ( problem === "" ) problem = I18n.get( "boards." + key ).replace( "{word}" , () => word );
    };
    text.split( /[\n,;]+/ ).forEach( ( entry ) => {
      const typed = entry.trim();
      const word = typed.replace( /[\s'’‘`.\-‐‑–]+/g , "" ).toUpperCase().normalize( "NFC" );
      if ( word === "" ) return;
      const letters = Array.from( word );
      if ( letters.some( ( letter ) => !/\p{Lu}/u.test( letter ) || !BoardRender.canDraw( letter ) ) ) refuse( "bad_letter" , typed );
      else if ( letters.length < 2 ) refuse( "too_short" , typed );
      else if ( letters.length > this.maxLength ) refuse( "too_long" , typed );
      else if ( words.includes( word ) ) repeated.push( word );
      else words.push( word );
    } );
    if ( problem === "" && words.length < 2 ) refuse( "too_few" , "" );
    if ( words.length > this.maxWords ) refuse( "too_many" , "" );
    return { words , repeated , problem };
  },

  start() {
    const input = Dom.get( "board-words" );
    const list = this.read( input.value );
    if ( list.problem !== "" ) {
      Dom.fieldError( input , list.problem );
      return;
    }
    Dom.clearFieldError( input );
    this.keep( "board-words" , input.value );
    if ( list.repeated.length > 0 ) Dom.toast( I18n.get( "boards.repeated" ).replace( "{words}" , () => list.repeated.join( ", " ) ) , "ok" );

    this.end();
    this.words = list.words;
    this.boards = [];
    this.shown = [];
    this.current = null;
    this.saved = null;
    this.page = 0;
    this.picked = false;
    this.flipped = false;
    this.limit = this.batch;
    this.state = "searching";
    this.worker = new Worker( "/js/board_solver.js" );
    this.worker.addEventListener( "message" , ( event ) => this.onMessage( event.data ) );
    this.worker.addEventListener( "error" , () => {
      this.end();
      this.settle( "stopped" );
      App.showError( I18n.get( "boards.search_failed" ) );
    } );
    this.worker.postMessage( { type: "start" , words: this.words , limit: this.limit } );
    this.paintState();
    this.paintBoard();
    this.paintPage();
  },

  onMessage( message ) {
    if ( message.type === "state" ) {
      if ( message.state === "done" ) this.end();
      this.settle( message.state );
      return;
    }
    const first = this.shown.length === 0;
    const start = this.page * this.perPage;
    const unfilled = this.shown.length < start + this.perPage;
    message.boards.forEach( ( board ) => {
      board.found = this.boards.length;
      this.boards.push( board );
      if ( this.passes( board ) ) this.shown.push( board );
    } );
    if ( first && this.shown.length > 0 ) {
      this.current = this.shown[ 0 ];
      this.paintBoard();
    }
    this.paintState();
    this.paintPosition();
    if ( unfilled ) this.paintPage();
    else this.paintPaging();
    if ( first && this.current ) {
      // On a phone the board is further down than the button that asked for it.
      const card = Dom.get( "board-preview-card" );
      if ( card.getBoundingClientRect().top > window.innerHeight * 0.6 ) Dom.reveal( card , "start" );
    }
  },

  end() {
    if ( this.worker ) this.worker.terminate();
    this.worker = null;
  },

  settle( state ) {
    this.state = state;
    this.arrange();
  },

  pause() {
    this.worker.postMessage( { type: "pause" } );
    this.settle( "paused" );
  },

  resume() {
    if ( this.state === "full" ) this.limit += this.batch;
    this.state = "searching";
    this.worker.postMessage( { type: "more" , limit: this.limit } );
    this.paintState();
  },

  stop() {
    this.end();
    this.settle( "stopped" );
  },

  // ---- The list ----

  passes( board ) {
    if ( !Dom.get( "board-fits" ).checked ) return true;
    return board.rows <= BoardRender.standard && board.columns <= BoardRender.standard;
  },

  compare( a , b ) {
    const area = a.rows * a.columns - b.rows * b.columns;
    const shape = Math.abs( a.rows - a.columns ) - Math.abs( b.rows - b.columns );
    const crossings = b.crossings - a.crossings;
    const sort = Dom.get( "board-sort" ).value;
    if ( sort === "compact" ) return area || shape || crossings || a.found - b.found;
    if ( sort === "crossings" ) return crossings || area || shape || a.found - b.found;
    return a.found - b.found;
  },

  // Filters and sorts everything found so far. The board being looked at stays
  // the one being looked at, unless the filter hides it.
  arrange() {
    this.shown = this.boards.filter( ( board ) => this.passes( board ) ).sort( ( a , b ) => this.compare( a , b ) );
    const keep = this.picked && this.shown.includes( this.current );
    const before = this.current;
    if ( !keep ) this.current = this.shown[ 0 ] || null;
    this.page = this.current ? Math.floor( this.shown.indexOf( this.current ) / this.perPage ) : 0;
    this.paintState();
    if ( this.current !== before ) this.paintBoard();
    else this.paintPosition();
    this.paintPage();
  },

  pick( board ) {
    this.current = board;
    this.picked = true;
    this.paintBoard();
    const page = Math.floor( this.shown.indexOf( board ) / this.perPage );
    if ( page !== this.page ) {
      this.page = page;
      this.paintPage();
    } else {
      this.markPicked();
    }
  },

  // Answers false at either end, or with nothing to step through.
  step( by ) {
    const next = this.shown[ this.shown.indexOf( this.current ) + by ];
    if ( !this.current || !next ) return false;
    this.pick( next );
    return true;
  },

  turn( by ) {
    const last = Math.max( 0 , Math.ceil( this.shown.length / this.perPage ) - 1 );
    this.page = Math.min( last , Math.max( 0 , this.page + by ) );
    this.paintPage();
  },

  // The board in the form that is drawn, saved and exported.
  layout( board ) {
    let placements = board.placements;
    if ( !placements ) {
      placements = [];
      for ( let index = 0 ; index < board.spots.length ; index += 4 ) {
        const [ word , row , col , down ] = board.spots.slice( index , index + 4 );
        placements.push( { word: this.words[ word ] , row , col , down: down === 1 } );
      }
    }
    return this.flipped ? BoardRender.flipped( { placements } ) : { placements };
  },

  // The words a board had no room for.
  missing( board ) {
    if ( !board.spots || board.spots.length / 4 === this.words.length ) return [];
    return this.words.filter( ( word , index ) => {
      for ( let at = 0 ; at < board.spots.length ; at += 4 ) if ( board.spots[ at ] === index ) return false;
      return true;
    } );
  },

  // ---- Painting ----

  paintState() {
    const count = this.boards.length.toLocaleString();
    const is = ( ...states ) => states.includes( this.state );
    let text = "";
    if ( is( "done" ) && this.boards.length === 0 ) text = I18n.get( "boards.state_none" );
    else if ( is( "done" ) && this.boards.length === 1 ) text = I18n.get( "boards.state_one" );
    else if ( !is( "idle" ) ) text = I18n.get( "boards.state_" + this.state ).replace( "{count}" , count );
    const line = Dom.get( "board-state" );
    // Read out when a search settles, not at every batch.
    line.setAttribute( "aria-live" , is( "searching" ) ? "off" : "polite" );
    Dom.text( line , text );
    Dom.show( Dom.get( "board-progress" ) , !is( "idle" ) );
    Dom.show( Dom.get( "board-spinner" ) , is( "searching" ) );
    Dom.show( Dom.get( "board-pause" ) , is( "searching" ) );
    Dom.show( Dom.get( "board-resume" ) , is( "paused" , "full" ) );
    Dom.text( Dom.get( "board-resume" ) , I18n.get( is( "full" ) ? "boards.more_button" : "boards.resume_button" ) );
    Dom.show( Dom.get( "board-stop" ) , is( "searching" , "paused" ) );

    const first = this.boards[ 0 ];
    const fewer = Boolean( first ) && this.missing( first ).length > 0;
    if ( fewer ) {
      Dom.text( Dom.get( "board-partial" ) , I18n.get( "boards.partial" )
        .replace( "{count}" , first.spots.length / 4 ).replace( "{total}" , this.words.length ) );
    }
    Dom.show( Dom.get( "board-partial" ) , fewer );
    Dom.show( Dom.get( "board-list-card" ) , this.boards.length > 1 );
    Dom.show( Dom.get( "board-nav" ) , this.boards.length > 1 );
  },

  paintBoard() {
    const canvas = Dom.get( "board-canvas" );
    const board = this.current;
    Dom.show( Dom.get( "board-tools" ) , Boolean( board ) );
    Dom.show( Dom.get( "board-save-card" ) , Boolean( board ) && this.canSave );
    Dom.show( Dom.get( "board-export-card" ) , Boolean( board ) );
    Dom.show( Dom.get( "board-update" ) , Boolean( this.saved ) );
    if ( !board ) {
      const key = this.state === "searching" ? "boards.looking" : this.boards.length > 0 ? "boards.none_fit" : "boards.empty";
      Dom.swap( canvas , Dom.el( "p" , { class: "text-body-secondary m-0" , text: I18n.get( key ) } ) );
      this.paintPosition();
      return;
    }
    const layout = this.layout( board );
    Dom.swap( canvas , BoardRender.svg( layout , this.style , I18n.get( "boards.picture" )
      .replace( "{words}" , () => layout.placements.map( ( each ) => each.word ).join( ", " ) ) ) );
    const size = BoardRender.size( layout );
    const missing = this.missing( board );
    let facts = I18n.get( "boards.facts" ).replace( "{columns}" , size.columns ).replace( "{rows}" , size.rows );
    if ( missing.length > 0 ) facts += " " + I18n.get( "boards.without" ).replace( "{words}" , () => missing.join( ", " ) );
    Dom.text( Dom.get( "board-facts" ) , facts );
    const name = Dom.get( "board-name" );
    if ( document.activeElement !== name ) name.value = this.saved ? this.saved.name : this.nameFor( layout );
    this.paintPosition();
  },

  nameFor( layout ) {
    const name = layout.placements.map( ( each ) => each.word ).sort().join( " " );
    return name.length <= 80 ? name : name.slice( 0 , 79 ).trim() + "…";
  },

  paintPosition() {
    const at = this.shown.indexOf( this.current );
    Dom.text( Dom.get( "board-position" ) , at < 0 ? "" : I18n.get( "boards.position" )
      .replace( "{number}" , ( at + 1 ).toLocaleString() ).replace( "{total}" , this.shown.length.toLocaleString() ) );
    Dom.get( "board-previous" ).disabled = at <= 0;
    Dom.get( "board-next" ).disabled = at < 0 || at >= this.shown.length - 1;
  },

  paintPage() {
    const start = this.page * this.perPage;
    const look = Object.assign( {} , this.style , { points: false , grid: false , background: "" , margin: 15 } );
    Dom.swap( Dom.get( "board-list" ) , ...this.shown.slice( start , start + this.perPage ).map( ( board , index ) => {
      const button = Dom.el( "button" , {
        class: "board-thumb",
        attrs: { type: "button" , "data-found": board.found , "aria-label": I18n.get( "boards.thumb" ).replace( "{number}" , ( start + index + 1 ).toLocaleString() ) },
        on: { click: () => {
          this.pick( board );
          Dom.reveal( Dom.get( "board-preview-card" ) );
        } },
      } );
      button.appendChild( BoardRender.svg( this.layout( board ) , look ) );
      return Dom.el( "div" , { class: "col" , children: [ button ] } );
    } ) );
    this.markPicked();
    this.paintPaging();
  },

  markPicked() {
    Dom.all( ".board-thumb" , Dom.get( "board-list" ) ).forEach( ( button ) => {
      const on = this.current !== null && button.getAttribute( "data-found" ) === String( this.current.found );
      if ( on ) button.setAttribute( "aria-current" , "true" );
      else button.removeAttribute( "aria-current" );
    } );
  },

  paintPaging() {
    const pages = Math.max( 1 , Math.ceil( this.shown.length / this.perPage ) );
    Dom.text( Dom.get( "board-page" ) , I18n.get( "boards.page" )
      .replace( "{page}" , ( this.page + 1 ).toLocaleString() ).replace( "{pages}" , pages.toLocaleString() ) );
    Dom.get( "board-page-previous" ).disabled = this.page === 0;
    Dom.get( "board-page-next" ).disabled = this.page >= pages - 1;
    Dom.show( Dom.get( "board-paging" ) , pages > 1 );
    Dom.show( Dom.get( "board-none-fit" ) , this.shown.length === 0 && this.boards.length > 0 );
  },

  // ---- How it looks ----

  watchStyle() {
    const set = ( id , read ) => Dom.get( id ).addEventListener( "change" , ( event ) => this.change( read( event.target ) ) );
    set( "board-tile" , ( input ) => ( { tile: input.value } ) );
    set( "board-ink" , ( input ) => ( { ink: input.value } ) );
    set( "board-background" , ( input ) => ( { background: input.value } ) );
    set( "board-transparent" , ( input ) => ( { background: input.checked ? "" : Dom.get( "board-background" ).value } ) );
    set( "board-points" , ( input ) => ( { points: input.checked } ) );
    set( "board-grid" , ( input ) => ( { grid: input.checked } ) );
    set( "board-margin" , ( input ) => ( { margin: Number( input.value ) } ) );
    Dom.onPress( Dom.get( "board-style-reset" ) , () => this.change( BoardRender.defaults ) );
  },

  change( fields ) {
    const before = this.style;
    const after = Object.assign( {} , before , fields );
    const apply = ( style ) => {
      this.style = style;
      this.keep( "board-style" , style );
      this.paintStyle();
      this.paintBoard();
      this.paintPage();
    };
    return Undo.run( { label: I18n.get( "undo.board_style" ) , merge: "board-style" , do: () => apply( after ) , undo: () => apply( before ) } );
  },

  paintStyle() {
    const { tile , ink , background , points , grid , margin } = this.style;
    Dom.get( "board-tile" ).value = tile;
    Dom.get( "board-ink" ).value = ink;
    if ( background ) Dom.get( "board-background" ).value = background;
    Dom.get( "board-background" ).disabled = background === "";
    Dom.get( "board-transparent" ).checked = background === "";
    Dom.get( "board-points" ).checked = points;
    Dom.get( "board-grid" ).checked = grid;
    Dom.get( "board-margin" ).value = margin;
  },

  onFlip() {
    const turn = () => {
      this.flipped = !this.flipped;
      this.paintBoard();
      this.paintPage();
    };
    return Undo.run( { label: I18n.get( "undo.board_flip" ) , do: turn , undo: turn } );
  },

  // ---- Keeping it ----

  paintExport() {
    const format = Dom.get( "board-format" ).value;
    Dom.show( Dom.get( "board-pixels-field" ) , format !== "svg" );
    Dom.show( Dom.get( "board-jpeg-note" ) , format === "jpeg" );
  },

  async onExport() {
    if ( !this.current ) return;
    const name = Dom.get( "board-name" ).value.trim() || this.nameFor( this.layout( this.current ) );
    try {
      await BoardRender.save( this.layout( this.current ) , this.style , Dom.get( "board-format" ).value , Number( Dom.get( "board-pixels" ).value ) , name );
    } catch ( error ) {
      App.showError( I18n.get( "boards.export_failed" ) );
    }
  },

  async onSave() {
    const board = this.current;
    if ( !board ) return;
    let made;
    try {
      made = await Api.saveBoard( Dom.get( "board-name" ).value , this.layout( board ).placements , this.style );
    } catch ( error ) {
      App.showError( I18n.get( "errors." + error.message ) || error.message );
      return;
    }
    Undo.saved( Dom.get( "board-save-form" ) );
    await SavedBoards.refresh();
    Undo.record( {
      label: I18n.get( "undo.board_saved" ),
      toast: true,
      undo: async () => { await Api.deleteBoard( made.id ); await SavedBoards.refresh(); },
      redo: async () => { await Api.restoreBoard( made.id ); await SavedBoards.refresh(); },
    } );
  },

  async onUpdate() {
    const id = this.saved.id;
    const before = { placements: this.saved.placements , style: this.saved.style };
    const after = { placements: this.layout( this.current ).placements , style: this.style };
    const put = async ( what ) => {
      const row = await Api.updateBoard( id , what.placements , what.style );
      if ( this.saved && this.saved.id === id ) this.saved = row;
      await SavedBoards.refresh();
    };
    try {
      await put( after );
    } catch ( error ) {
      App.showError( error.message );
      return;
    }
    Undo.record( { label: I18n.get( "undo.board_changed" ) , toast: true , undo: () => put( before ) , redo: () => put( after ) } );
  },

  // Opens a saved board here, to look at, restyle or download. mine is false
  // for an admin looking at someone else's, which they may not change.
  open( row , mine ) {
    this.end();
    const size = BoardRender.size( row );
    this.words = row.placements.map( ( each ) => each.word );
    this.boards = [ { placements: row.placements , rows: size.rows , columns: size.columns , crossings: 0 , found: 0 } ];
    this.shown = this.boards.slice();
    this.current = this.boards[ 0 ];
    this.saved = mine ? row : null;
    this.page = 0;
    this.flipped = false;
    this.picked = true;
    this.state = "idle";
    this.style = Object.assign( {} , BoardRender.defaults , row.style );
    Dom.get( "board-words" ).value = this.words.join( "\n" );
    Dom.clearFieldError( Dom.get( "board-words" ) );
    this.paintStyle();
    this.paintState();
    this.paintBoard();
    if ( !mine ) Dom.get( "board-name" ).value = row.name;
    this.paintPage();
    Nav.show( "board-maker" );
  },

  // The arrow keys, on this screen only.
  arrow( by ) {
    if ( !App.currentUser || Nav.current() !== "board-maker" ) return false;
    return this.step( by );
  },
};

Shortcuts.register( { id: "board_previous" , label: "shortcuts.board_previous" , keys: [ "ArrowLeft" ] , run: () => BoardMaker.arrow( -1 ) } );
Shortcuts.register( { id: "board_next" , label: "shortcuts.board_next" , keys: [ "ArrowRight" ] , run: () => BoardMaker.arrow( 1 ) } );
