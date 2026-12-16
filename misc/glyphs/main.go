// Command glyphs writes static/js/board_glyphs.js: the outlines of every
// capital letter and digit in Go Bold, which the tiles are drawn with. An
// exported file then needs no font on the machine that opens it.
//
//	go run ./misc/glyphs > static/js/board_glyphs.js
package main

import (
	fmt "fmt"
	os "os"
	strings "strings"
	unicode "unicode"

	font "golang.org/x/image/font"
	gobold "golang.org/x/image/font/gofont/gobold"
	sfnt "golang.org/x/image/font/sfnt"
	fixed "golang.org/x/image/math/fixed"
)

// The outlines are in units of 1/1000 of the font size, y down, with the
// baseline at 0.
const em = 1000

// lastLetter is the end of the Cyrillic block; Latin and Greek come before it.
const lastLetter = 0x04FF

func main() {
	face , err := sfnt.Parse( gobold.TTF )
	if err != nil {
		fmt.Fprintln( os.Stderr , err )
		os.Exit( 1 )
	}
	var buffer sfnt.Buffer
	ppem := fixed.I( em )
	fmt.Println( "// Written by misc/glyphs; do not edit. Each letter is its width and its outline" )
	fmt.Println( "// (an SVG path), in 1/1000 of the font size, with the baseline at y = 0." )
	fmt.Println( "// The shapes are Go Bold, Copyright (c) 2016 Bigelow & Holmes Inc., used under" )
	fmt.Println( "// its BSD-style license: https://go.dev/blog/go-fonts" )
	fmt.Println( "const BoardGlyphs = {" )
	for char := rune( '0' ) ; char <= lastLetter ; char++ {
		digit := char >= '0' && char <= '9'
		if digit == false && unicode.IsUpper( char ) == false { continue }
		index , err := face.GlyphIndex( &buffer , char )
		if err != nil || index == 0 { continue }
		segments , err := face.LoadGlyph( &buffer , index , ppem , nil )
		if err != nil || len( segments ) == 0 { continue }
		outline := path( segments )
		width , err := face.GlyphAdvance( &buffer , index , ppem , font.HintingNone )
		if err != nil { continue }
		fmt.Printf( "  %q: [ %d , %q ],\n" , string( char ) , width.Round() , outline )
	}
	fmt.Println( "};" )
}

func path( segments sfnt.Segments ) ( result string ) {
	names := map[ sfnt.SegmentOp ]string{ sfnt.SegmentOpMoveTo: "M" , sfnt.SegmentOpLineTo: "L" , sfnt.SegmentOpQuadTo: "Q" , sfnt.SegmentOpCubeTo: "C" }
	points := map[ sfnt.SegmentOp ]int{ sfnt.SegmentOpMoveTo: 1 , sfnt.SegmentOpLineTo: 1 , sfnt.SegmentOpQuadTo: 2 , sfnt.SegmentOpCubeTo: 3 }
	var builder strings.Builder
	for index , segment := range segments {
		if segment.Op == sfnt.SegmentOpMoveTo && index > 0 { builder.WriteString( "Z" ) }
		builder.WriteString( names[ segment.Op ] )
		for point := 0 ; point < points[ segment.Op ] ; point++ {
			if point > 0 { builder.WriteByte( ' ' ) }
			fmt.Fprintf( &builder , "%d %d" , segment.Args[ point ].X.Round() , segment.Args[ point ].Y.Round() )
		}
	}
	builder.WriteString( "Z" )
	result = builder.String()
	return
}
