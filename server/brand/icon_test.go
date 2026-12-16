package brand

import (
	bytes "bytes"
	image "image"
	os "os"
	testing "testing"
)

// The app's own logo has see-through corners, which the browser icons keep and
// the home-screen icon must not.
func TestOwnIconCorners( t *testing.T ) {
	own , err := os.ReadFile( "../../static/" + OwnIcon )
	if err != nil { t.Fatal( err ) }
	files := Build( From( "Scrabble Names" , "" , "" , "" ) , own )
	for name , opaque := range map[ string ]bool{ "/icon-192.png": false , "/icon-512.png": false , "/apple-touch-icon.png": true } {
		picture , _ , err := image.Decode( bytes.NewReader( files[ name ].body ) )
		if err != nil { t.Fatal( name , err ) }
		_ , _ , _ , alpha := picture.At( 0 , 0 ).RGBA()
		if ( alpha == 0xffff ) != opaque { t.Errorf( "%s: corner alpha %#x, want opaque %v" , name , alpha , opaque ) }
	}
}
