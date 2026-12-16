// Finds every way a list of words can be joined into one Scrabble-style group.
// board_maker.js runs this file as a Web Worker, so a long search never freezes
// the page.
//
// A board is legal when every word is on it once, across or down, they all
// hang together, and every run of two or more touching letters is one of the
// words.
//
// Each board is reached exactly once, so nothing has to be remembered to avoid
// repeats. One word is fixed, across, at the origin: every board contains it,
// so no board is missed, and a board and its mirror image (across and down
// swapped) count as one. From there the search keeps an ordered list of the
// placements that cross a word already down. It tries each in turn and, having
// tried one, never uses it again further along the list. Any set of placements
// can then only be picked up in one order.
//
// The search gives up on a position only for things no later word can repair: a
// letter that disagrees, a word made longer, or a run of letters that is not
// part of a word still to come. An unfinished run is allowed for a while, since
// a tight block (four words around a 2 x 2 square) has to pass through one.
"use strict";

const BoardSolver = {
  ACROSS: 1,
  DOWN: 2,
  // How many branches the search is split into. They take turns, so the first
  // boards found differ in more than where the last word went.
  branches: 400,
  // Steps a branch gets before the next one has its turn.
  turn: 2000,

  // Masks hold one bit per word, so a list is at most 30 words.
  create( words ) {
    return new BoardSearch( words );
  },
};

class BoardSearch {
  constructor( words ) {
    this.words = words;
    this.codes = words.map( ( word ) => Array.from( word , ( letter ) => letter.charCodeAt( 0 ) ) );
    this.adjacent = words.map( ( word , a ) => {
      let mask = 0;
      words.forEach( ( other , b ) => {
        if ( a !== b && Array.from( word ).some( ( letter ) => other.includes( letter ) ) ) mask |= 1 << b;
      } );
      return mask;
    } );
    // Every part of every word, with the words it is part of.
    this.parts = new Map();
    words.forEach( ( word , index ) => {
      for ( let from = 0 ; from < word.length ; from++ ) {
        for ( let to = from + 2 ; to <= word.length ; to++ ) {
          const part = word.slice( from , to );
          this.parts.set( part , ( this.parts.get( part ) || 0 ) | 1 << index );
        }
      }
    } );
    const total = words.reduce( ( sum , word ) => sum + word.length , 0 );
    this.size = 2 * total + 4;
    this.origin = total + 2;
    this.letters = new Uint16Array( this.size * this.size );
    this.cover = new Uint8Array( this.size * this.size );
    this.results = this.run();
  }

  // Steps the search for about milliseconds, handing each board to found.
  // Answers true when there is nothing left to find. found answers false to
  // stop early.
  work( milliseconds , found ) {
    const until = Date.now() + milliseconds;
    while ( Date.now() < until ) {
      const next = this.results.next();
      if ( next.done ) return true;
      if ( next.value && found( next.value ) === false ) return false;
    }
    return false;
  }

  // Yields boards, and null now and then so the caller can look up. The most
  // words that can be joined come first: if any board has that many, boards
  // with fewer are not looked for.
  *run() {
    const components = this.components();
    const most = Math.max( ...components.map( ( mask ) => this.count( mask ) ) );
    for ( let size = most ; size >= 2 ; size-- ) {
      let any = false;
      for ( const component of components ) {
        for ( const subset of this.subsets( component , size ) ) {
          for ( const board of this.search( subset ) ) {
            if ( board ) any = true;
            yield board;
          }
        }
      }
      if ( any ) return;
    }
  }

  count( mask ) {
    let total = 0;
    for ( ; mask ; mask &= mask - 1 ) total++;
    return total;
  }

  // The words reachable from start by shared letters, inside allowed.
  spread( start , allowed ) {
    let reached = start & allowed;
    let edge = reached;
    while ( edge ) {
      const bit = edge & -edge;
      edge ^= bit;
      const fresh = this.adjacent[ 31 - Math.clz32( bit ) ] & allowed & ~reached;
      reached |= fresh;
      edge |= fresh;
    }
    return reached;
  }

  components() {
    const found = [];
    let left = this.words.length === 32 ? -1 : ( 1 << this.words.length ) - 1;
    while ( left ) {
      const component = this.spread( left & -left , left );
      found.push( component );
      left &= ~component;
    }
    return found;
  }

  // Every group of size words within component that shared letters could join.
  *subsets( component , size ) {
    const members = [];
    for ( let index = 0 ; index < this.words.length ; index++ ) if ( component & 1 << index ) members.push( 1 << index );
    if ( members.length < size ) return;
    const pick = function* ( from , mask , left ) {
      if ( left === 0 ) {
        yield mask;
        return;
      }
      for ( let index = from ; index <= members.length - left ; index++ ) yield* pick( index + 1 , mask | members[ index ] , left - 1 );
    };
    for ( const mask of pick( 0 , 0 , size ) ) {
      if ( this.spread( mask & -mask , mask ) === mask ) yield mask;
      else yield* [];
    }
  }

  // Every board using exactly the words in mask.
  *search( mask ) {
    this.letters.fill( 0 );
    this.cover.fill( 0 );
    this.placed = [];
    this.left = mask;
    this.target = this.count( mask );
    // The longest word first: it has the most places to cross.
    let root = 31 - Math.clz32( mask );
    this.words.forEach( ( word , index ) => {
      if ( mask & 1 << index && word.length > this.words[ root ].length ) root = index;
    } );
    const first = { word: root , at: this.origin * this.size + this.origin - ( this.words[ root ].length >> 1 ) , step: 1 };
    this.place( first );
    const start = { placed: [ first ] , stack: [ this.frame( [] , 0 ) ] };
    this.lift( start );

    let queue = [ start ];
    while ( queue.length > 0 && queue.length < BoardSolver.branches ) {
      const wider = [];
      for ( const branch of queue ) {
        this.lay( branch );
        yield* this.split( branch , wider );
        this.lift( branch );
        yield null;
      }
      queue = wider;
      if ( queue.length > 0 && queue[ 0 ].placed.length >= this.target - 1 ) break;
    }
    this.shuffle( queue );
    while ( queue.length > 0 ) {
      const going = [];
      for ( const branch of queue ) {
        this.lay( branch );
        const board = this.advance( branch );
        this.lift( branch );
        if ( branch.stack.length > 0 ) going.push( branch );
        yield board;
      }
      queue = going;
    }
  }

  // The same order every time, so the same words give the same list.
  shuffle( list ) {
    let seed = 7;
    for ( let index = list.length - 1 ; index > 0 ; index-- ) {
      seed = ( seed * 1103515245 + 12345 ) % 2147483648;
      const other = seed % ( index + 1 );
      [ list[ index ] , list[ other ] ] = [ list[ other ] , list[ index ] ];
    }
  }

  // Puts a branch's words on the grid, and takes them off again.
  lay( branch ) {
    for ( const placement of branch.placed ) this.place( placement );
  }

  lift( branch ) {
    branch.placed = this.placed.slice();
    while ( this.placed.length > 0 ) this.unplace();
  }

  // One branch for each choice a branch's first frame has.
  *split( branch , wider ) {
    const frame = branch.stack[ 0 ];
    while ( this.alive( frame ) ) {
      this.place( frame.options[ frame.next++ ] );
      if ( this.placed.length === this.target ) {
        if ( this.complete() ) yield this.board();
      } else {
        wider.push( { placed: this.placed.slice() , stack: [ this.frame( frame.options , frame.next ) ] } );
      }
      this.unplace();
    }
  }

  // Runs a branch until it finds a board (answered), finishes (its stack is
  // empty) or has had its turn.
  advance( branch ) {
    const stack = branch.stack;
    for ( let steps = 0 ; steps < BoardSolver.turn && stack.length > 0 ; steps++ ) {
      const frame = stack[ stack.length - 1 ];
      if ( !this.alive( frame ) ) {
        stack.pop();
        if ( stack.length > 0 ) this.unplace();
        continue;
      }
      this.place( frame.options[ frame.next++ ] );
      if ( this.placed.length < this.target ) {
        stack.push( this.frame( frame.options , frame.next ) );
        continue;
      }
      const board = this.complete() ? this.board() : null;
      this.unplace();
      if ( board ) return board;
    }
    return null;
  }

  // The choices once the newest word is down: those still open and still
  // legal, then the ones the newest word brings.
  frame( options , from ) {
    const next = [];
    for ( let index = from ; index < options.length ; index++ ) {
      if ( this.legal( options[ index ] ) ) next.push( options[ index ] );
    }
    this.crossings( this.placed[ this.placed.length - 1 ] , next );
    // words[ i ]: the words that still have a choice at i or later.
    const words = new Int32Array( next.length + 1 );
    for ( let index = next.length - 1 ; index >= 0 ; index-- ) words[ index ] = words[ index + 1 ] | 1 << next[ index ].word;
    return { options: next , words , next: 0 , checked: 0 };
  }

  // Whether every word still to come could yet be joined on, directly or
  // through another word still to come.
  alive( frame ) {
    if ( frame.next >= frame.options.length ) return false;
    const direct = frame.words[ frame.next ];
    if ( direct === frame.checked ) return true;
    if ( this.spread( direct , this.left ) !== this.left ) return false;
    frame.checked = direct;
    return true;
  }

  // Adds every legal placement crossing the word just placed. One that also
  // crosses an older word was listed when that word went down, so it is left out.
  crossings( placement , list ) {
    const codes = this.codes[ placement.word ];
    const step = placement.step === 1 ? this.size : 1;
    const own = step === 1 ? BoardSolver.DOWN : BoardSolver.ACROSS;
    for ( let index = 0 ; index < codes.length ; index++ ) {
      const cell = placement.at + index * placement.step;
      for ( let left = this.left ; left ; left &= left - 1 ) {
        const word = 31 - Math.clz32( left & -left );
        const other = this.codes[ word ];
        for ( let spot = 0 ; spot < other.length ; spot++ ) {
          if ( other[ spot ] !== codes[ index ] ) continue;
          const option = { word , at: cell - spot * step , step };
          let older = false;
          for ( let each = 0 ; each < other.length && !older ; each++ ) {
            older = each !== spot && ( this.cover[ option.at + each * step ] & own ) !== 0;
          }
          if ( !older && this.legal( option ) ) list.push( option );
        }
      }
    }
  }

  legal( option ) {
    const { letters , cover } = this;
    const { at , step } = option;
    const bit = 1 << option.word;
    if ( !( this.left & bit ) ) return false;
    const codes = this.codes[ option.word ];
    if ( letters[ at - step ] || letters[ at + codes.length * step ] ) return false;
    const along = step === 1 ? BoardSolver.ACROSS : BoardSolver.DOWN;
    const side = step === 1 ? this.size : 1;
    for ( let index = 0 ; index < codes.length ; index++ ) {
      const cell = at + index * step;
      if ( letters[ cell ] ) {
        if ( letters[ cell ] !== codes[ index ] || cover[ cell ] & along ) return false;
        continue;
      }
      if ( !letters[ cell - side ] && !letters[ cell + side ] ) continue;
      // Touching letters beside this one: part of a word still to come, and
      // never the end of a word already down.
      const across = along ^ 3;
      let from = cell;
      while ( letters[ from - side ] ) {
        from -= side;
        if ( cover[ from ] & across ) return false;
      }
      let run = "";
      for ( let spot = from ; spot === cell || letters[ spot ] ; spot += side ) {
        if ( cover[ spot ] & across ) return false;
        run += String.fromCharCode( spot === cell ? codes[ index ] : letters[ spot ] );
      }
      if ( !( this.parts.get( run ) & this.left & ~bit ) ) return false;
    }
    return true;
  }

  place( placement ) {
    const codes = this.codes[ placement.word ];
    const along = placement.step === 1 ? BoardSolver.ACROSS : BoardSolver.DOWN;
    for ( let index = 0 , cell = placement.at ; index < codes.length ; index++ , cell += placement.step ) {
      this.letters[ cell ] = codes[ index ];
      this.cover[ cell ] |= along;
    }
    this.left &= ~( 1 << placement.word );
    this.placed.push( placement );
  }

  unplace() {
    const placement = this.placed.pop();
    const length = this.codes[ placement.word ].length;
    const along = placement.step === 1 ? BoardSolver.ACROSS : BoardSolver.DOWN;
    for ( let index = 0 , cell = placement.at ; index < length ; index++ , cell += placement.step ) {
      this.cover[ cell ] &= ~along;
      if ( this.cover[ cell ] === 0 ) this.letters[ cell ] = 0;
    }
    this.left |= 1 << placement.word;
  }

  // Every word is down: no run of touching letters may be left that is not one.
  complete() {
    for ( const placement of this.placed ) {
      const across = placement.step === 1 ? BoardSolver.DOWN : BoardSolver.ACROSS;
      const side = placement.step === 1 ? this.size : 1;
      const length = this.codes[ placement.word ].length;
      for ( let index = 0 , cell = placement.at ; index < length ; index++ , cell += placement.step ) {
        if ( !( this.cover[ cell ] & across ) && ( this.letters[ cell - side ] || this.letters[ cell + side ] ) ) return false;
      }
    }
    return true;
  }

  // The finished board, moved so its top left corner is 0, 0. spots holds
  // four numbers per word: its index, row, column, and 1 for down.
  board() {
    let top = Infinity;
    let left = Infinity;
    let bottom = 0;
    let right = 0;
    let cells = 0;
    const spots = [];
    for ( const placement of this.placed ) {
      const row = Math.floor( placement.at / this.size );
      const column = placement.at % this.size;
      const down = placement.step === 1 ? 0 : 1;
      const reach = this.words[ placement.word ].length - 1;
      top = Math.min( top , row );
      left = Math.min( left , column );
      bottom = Math.max( bottom , row + ( down ? reach : 0 ) );
      right = Math.max( right , column + ( down ? 0 : reach ) );
      cells += reach + 1;
      spots.push( placement.word , row , column , down );
      for ( let index = 0 ; index <= reach ; index++ ) if ( down && this.cover[ placement.at + index * placement.step ] === 3 ) cells--;
    }
    for ( let index = 0 ; index < spots.length ; index += 4 ) {
      spots[ index + 1 ] -= top;
      spots[ index + 2 ] -= left;
    }
    const letters = this.placed.reduce( ( sum , placement ) => sum + this.words[ placement.word ].length , 0 );
    return { spots , rows: bottom - top + 1 , columns: right - left + 1 , crossings: letters - cells };
  }
}

// The worker's side. In: { type: "start" , words , limit }, { type: "more" ,
// limit }, { type: "pause" }, { type: "resume" }. Out: { type: "boards" ,
// boards } and { type: "state" , state: "full" | "done" }. To stop for good,
// the page ends the worker.
if ( typeof importScripts === "function" ) {
  const job = { search: null , limit: 0 , found: 0 , paused: false , over: false , queued: false };

  const step = () => {
    job.queued = false;
    if ( !job.search || job.paused || job.over ) return;
    const boards = [];
    const over = job.search.work( 40 , ( board ) => {
      boards.push( board );
      job.found++;
      return job.found < job.limit && boards.length < 250;
    } );
    if ( boards.length > 0 ) self.postMessage( { type: "boards" , boards } );
    if ( over ) {
      job.over = true;
      self.postMessage( { type: "state" , state: "done" } );
    } else if ( job.found >= job.limit ) {
      job.paused = true;
      self.postMessage( { type: "state" , state: "full" } );
    } else {
      queue();
    }
  };

  const queue = () => {
    if ( job.queued ) return;
    job.queued = true;
    self.setTimeout( step , 0 );
  };

  self.addEventListener( "message" , ( event ) => {
    const message = event.data;
    if ( message.type === "start" ) {
      job.search = BoardSolver.create( message.words );
      job.limit = message.limit;
    }
    if ( message.type === "more" ) job.limit = message.limit;
    job.paused = message.type === "pause";
    queue();
  } );
}
