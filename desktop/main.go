// m-tools: a personal toolbox, deployed as a static web app (GitHub Pages)
// and packaged as a desktop shell with MyGo (webview). All tool logic lives
// in the frontend (src/); the Go side is only the desktop window.
package main

import (
	"log"

	"github.com/egoist/mygo"
	mtools "github.com/sdttttt/m-tools"
)

// windowBackground mirrors the page's canvas pair (Primer bgColor-default:
// white in light, #0d1117 in dark). CSS light-dark() picks the fill from
// the OS scheme until the page repaints over it.
const windowBackground = "light-dark(#ffffff, #0d1117)"

func main() {
	mygo.App.WhenReady(func() {
		mygo.NewWindow(mygo.WindowOptions{
			Title:           mtools.AppName,
			Width:           960,
			Height:          640,
			MinWidth:        480,
			MinHeight:       360,
			BackgroundColor: windowBackground,
			// Opens where the user left it last time.
			StateKey: "main",
			// The frontend: devUrl during `mygo dev`, frontendDist
			// embedded by `mygo build` otherwise (see mygo.config.ts).
			URL: "/",
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
