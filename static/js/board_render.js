// Draws a board as an SVG, and turns that into a file. The screens, the small
// previews and the exports all come from BoardRender.svg, so a file looks like
// what was on screen.
//
// A board here is { placements: [ { word , row , col , down } ] }, its top left
// corner at 0, 0. Colors are attributes rather than styles: the page's
// Content-Security-Policy refuses inline styles, and some print and cutting
// programs ignore them.
const BoardRender = {
  // One square, in the SVG's own units.
  square: 100,
  standard: 15,

  defaults: {
    tile: "#f0d9a8",
    ink: "#2b2118",
    // "" is transparent.
    background: "",
    points: true,
    grid: false,
    // Room around the board, in hundredths of a square.
    margin: 50,
  },

  // The bonus squares of a standard board: one quarter, mirrored twice.
  // T and D multiply a word, t and d a letter.
  bonus: [
    "T..d...T",
    ".D...t..",
    "..D...d.",
    "d..D...d",
    "....D...",
    ".t...t..",
    "..d...d.",
    "T..d...D",
  ],
  bonusColors: { T: "#d8574a" , D: "#eba9a0" , t: "#3f87b5" , d: "#a8cfe3" , ".": "#d9d2bd" },
  boardColor: "#f4efe0",

  values: ( function () {
    const values = {};
    [ [ 1 , "AEIOULNSTR" ] , [ 2 , "DG" ] , [ 3 , "BCMP" ] , [ 4 , "FHVWY" ] , [ 5 , "K" ] , [ 8 , "JX" ] , [ 10 , "QZ" ] ].forEach( ( entry ) => {
      Array.from( entry[ 1 ] ).forEach( ( letter ) => { values[ letter ] = entry[ 0 ]; } );
    } );
    return values;
  } )(),

  // The English value of a letter. An accented one counts as its plain letter,
  // and one English has no tile for has no value.
  valueOf( letter ) {
    return this.values[ letter.normalize( "NFD" ).charAt( 0 ) ] || 0;
  },

  canDraw( letter ) {
    return Object.prototype.hasOwnProperty.call( BoardGlyphs , letter );
  },

  // The letters by square: "row,col" -> letter.
  cells( board ) {
    const cells = new Map();
    board.placements.forEach( ( placement ) => {
      Array.from( placement.word ).forEach( ( letter , index ) => {
        cells.set( ( placement.row + ( placement.down ? index : 0 ) ) + "," + ( placement.col + ( placement.down ? 0 : index ) ) , letter );
      } );
    } );
    return cells;
  },

  size( board ) {
    let rows = 0;
    let columns = 0;
    board.placements.forEach( ( placement ) => {
      const length = placement.word.length;
      rows = Math.max( rows , placement.row + ( placement.down ? length : 1 ) );
      columns = Math.max( columns , placement.col + ( placement.down ? 1 : length ) );
    } );
    return { rows , columns };
  },

  flipped( board ) {
    return { placements: board.placements.map( ( each ) => ( { word: each.word , row: each.col , col: each.row , down: !each.down } ) ) };
  },

  // a moved toward b by part of the way, as #rrggbb.
  mix( a , b , part ) {
    const channel = ( color , at ) => parseInt( color.slice( at , at + 2 ) , 16 );
    return "#" + [ 1 , 3 , 5 ].map( ( at ) => {
      const value = Math.round( channel( a , at ) + ( channel( b , at ) - channel( a , at ) ) * part );
      return value.toString( 16 ).padStart( 2 , "0" );
    } ).join( "" );
  },

  node( tag , attributes ) {
    const node = document.createElementNS( "http://www.w3.org/2000/svg" , tag );
    Object.entries( attributes ).forEach( ( entry ) => node.setAttribute( entry[ 0 ] , String( entry[ 1 ] ) ) );
    return node;
  },

  // text drawn as outlines, centered on x, with its baseline at y.
  text( text , x , y , size , fill ) {
    const scale = size / 1000;
    const glyphs = Array.from( text ).map( ( letter ) => BoardGlyphs[ letter ] ).filter( Boolean );
    const group = this.node( "g" , { fill } );
    let pen = x - glyphs.reduce( ( sum , glyph ) => sum + glyph[ 0 ] , 0 ) * scale / 2;
    glyphs.forEach( ( glyph ) => {
      group.appendChild( this.node( "path" , { d: glyph[ 1 ] , transform: "translate(" + pen.toFixed( 2 ) + " " + y + ") scale(" + scale + ")" } ) );
      pen += glyph[ 0 ] * scale;
    } );
    return group;
  },

  // Where the grid starts and how big it is. A board that fits goes on a
  // standard one, moved so a tile covers the middle square, as the game asks.
  frame( size , cells , grid ) {
    if ( !grid ) return { top: 0 , left: 0 , rows: size.rows , columns: size.columns };
    const standard = this.standard;
    if ( size.rows > standard || size.columns > standard ) {
      return { top: 1 , left: 1 , rows: size.rows + 2 , columns: size.columns + 2 };
    }
    const middle = ( standard - 1 ) / 2;
    const ideal = { top: ( standard - size.rows ) / 2 , left: ( standard - size.columns ) / 2 };
    let best = null;
    cells.forEach( ( letter , key ) => {
      const [ row , column ] = key.split( "," ).map( Number );
      const top = middle - row;
      const left = middle - column;
      if ( top < 0 || left < 0 || top + size.rows > standard || left + size.columns > standard ) return;
      const off = Math.abs( top - ideal.top ) + Math.abs( left - ideal.left );
      if ( !best || off < best.off ) best = { top , left , off };
    } );
    if ( !best ) best = { top: Math.floor( ideal.top ) , left: Math.floor( ideal.left ) };
    return { top: best.top , left: best.left , rows: standard , columns: standard , bonus: true };
  },

  bonusAt( row , column ) {
    const fold = ( value ) => Math.min( value , this.standard - 1 - value );
    return this.bonus[ fold( row ) ].charAt( fold( column ) );
  },

  svg( board , style , label ) {
    const look = Object.assign( {} , this.defaults , style );
    const unit = this.square;
    const cells = this.cells( board );
    const frame = this.frame( this.size( board ) , cells , look.grid );
    const width = frame.columns * unit + 2 * look.margin;
    const height = frame.rows * unit + 2 * look.margin;
    const root = this.node( "svg" , { xmlns: "http://www.w3.org/2000/svg" , viewBox: "0 0 " + width + " " + height , width , height } );
    if ( label ) {
      root.setAttribute( "role" , "img" );
      const title = this.node( "title" , {} );
      title.textContent = label;
      root.appendChild( title );
    } else {
      root.setAttribute( "aria-hidden" , "true" );
    }
    if ( look.background ) root.appendChild( this.node( "rect" , { width , height , fill: look.background } ) );

    if ( look.grid ) {
      root.appendChild( this.node( "rect" , { x: look.margin , y: look.margin , width: frame.columns * unit , height: frame.rows * unit , fill: this.boardColor } ) );
      for ( let row = 0 ; row < frame.rows ; row++ ) {
        for ( let column = 0 ; column < frame.columns ; column++ ) {
          root.appendChild( this.node( "rect" , {
            x: look.margin + column * unit + 3,
            y: look.margin + row * unit + 3,
            width: unit - 6,
            height: unit - 6,
            rx: 6,
            fill: this.bonusColors[ frame.bonus ? this.bonusAt( row , column ) : "." ],
          } ) );
        }
      }
    }

    const edge = this.mix( look.tile , "#000000" , 0.28 );
    const shine = this.mix( look.tile , "#ffffff" , 0.45 );
    cells.forEach( ( letter , key ) => {
      const [ row , column ] = key.split( "," ).map( Number );
      const x = look.margin + ( frame.left + column ) * unit;
      const y = look.margin + ( frame.top + row ) * unit;
      root.appendChild( this.node( "rect" , { x: x + 3 , y: y + 5 , width: 94 , height: 92 , rx: 11 , fill: edge } ) );
      root.appendChild( this.node( "rect" , { x: x + 3 , y: y + 3 , width: 94 , height: 88 , rx: 11 , fill: shine } ) );
      root.appendChild( this.node( "rect" , { x: x + 3 , y: y + 5.5 , width: 94 , height: 85.5 , rx: 10 , fill: look.tile } ) );
      const value = look.points ? this.valueOf( letter ) : 0;
      // An accent sits above the capital, so those letters are a little smaller.
      const accented = letter.normalize( "NFD" ).length > 1;
      const size = accented ? 58 : 68;
      root.appendChild( this.text( letter , x + ( value ? 46 : 50 ) , y + ( accented ? 74 : 72 ) , size , look.ink ) );
      if ( value ) root.appendChild( this.text( String( value ) , x + ( value > 9 ? 81 : 85 ) , y + 85 , 20 , look.ink ) );
    } );
    return root;
  },

  source( board , style , label ) {
    return new XMLSerializer().serializeToString( this.svg( board , style , label ) );
  },

  // The board as a picture whose longer side is pixels long. A JPEG cannot be
  // transparent, so it gets white where there is no background color.
  async picture( board , style , type , pixels , label ) {
    const look = Object.assign( {} , style );
    if ( type === "image/jpeg" && !look.background ) look.background = "#ffffff";
    const root = this.svg( board , look , label );
    const width = Number( root.getAttribute( "width" ) );
    const height = Number( root.getAttribute( "height" ) );
    const scale = pixels / Math.max( width , height );
    const canvas = document.createElement( "canvas" );
    canvas.width = Math.round( width * scale );
    canvas.height = Math.round( height * scale );
    root.setAttribute( "width" , canvas.width );
    root.setAttribute( "height" , canvas.height );
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent( new XMLSerializer().serializeToString( root ) );
    await image.decode();
    canvas.getContext( "2d" ).drawImage( image , 0 , 0 , canvas.width , canvas.height );
    const blob = await new Promise( ( resolve ) => canvas.toBlob( resolve , type , 0.95 ) );
    if ( !blob ) throw new Error( I18n.get( "boards.export_failed" ) );
    return blob;
  },

  // format is svg, png or jpeg.
  async save( board , style , format , pixels , name ) {
    const blob = format === "svg"
      ? new Blob( [ this.source( board , style , name ) ] , { type: "image/svg+xml" } )
      : await this.picture( board , style , "image/" + format , pixels , name );
    const file = ( name.replace( /[^\p{L}\p{N}]+/gu , "-" ).replace( /^-+|-+$/g , "" ).slice( 0 , 80 ) || "board" ) + "." + ( format === "jpeg" ? "jpg" : format );
    const url = URL.createObjectURL( blob );
    const link = Dom.el( "a" , { attrs: { href: url , download: file } } );
    document.body.appendChild( link );
    link.click();
    link.remove();
    window.setTimeout( () => URL.revokeObjectURL( url ) , 10000 );
  },
};
