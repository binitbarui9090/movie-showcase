# Movie Showcase

My sixteen favourite movies, in order, on one page. Plain HTML, CSS and JavaScript modules with raw WebGL2: no framework, no build step.

**Live:** <https://top15-movie-showcase.netlify.app>

## What it does

- **Loader:** the posters unfold around a portrait and fold away behind it.
- **Portrait:** has real depth. The person follows the mouse, the moon and the clouds go the other way.
- **Movie list:** hovering a row shows its poster, which bends like cloth when the mouse crosses it.
- **Movie page:** the list opens in the middle and the chosen row becomes the heading. Images bend while scrolling.
- **Type:** all text floats after the mouse and goes soft and wet where it is touched.
- **Fallbacks:** works without WebGL, with reduced motion, on touch screens and with the keyboard.

## Run it

It needs a web server, because browsers do not load modules from `file://`.

```bash
python3 -m http.server 5173
```

Then open <http://localhost:5173>.

## Make it your own

| What | Where |
| --- | --- |
| Movies, texts and image paths | `data/movies.json` |
| Colours, type and spacing | `css/style.css` |
| How far text moves with the mouse | `LAYERS` in `js/depth.js` |
| How long text stays wet | `LIFE` in `js/wet.js` |
| Depth of the portrait | `DEPTH` in `js/portrait.js` |
| Feel of the scrolling | `LERP` and `SOFTEN` in `js/scroll.js` |

`netlify.toml` holds the hosting settings. Any static host works.

## Credits

- Layout and motion are inspired by [surya-aditya.com](https://surya-aditya.com/), designed by [Obys Agency](https://obys.agency). The code here is written from scratch.
- Smooth scrolling: [Lenis](https://github.com/darkroomengineering/lenis) (MIT, see `js/vendor/lenis.LICENSE`).
- Typeface: [Archivo](https://fonts.google.com/specimen/Archivo), from Google Fonts.

## License

The **code** is released under the [MIT License](LICENSE). The **images are not**:

- **Posters and stills** (`assets/posters`, `assets/stills`) belong to their studios. They are here only to show which movie is meant. Replace them if you reuse this project.
- **Director photos** (`assets/directors`) come from Wikimedia Commons under Creative Commons licenses. They are cropped, and shown in black and white. The photographer, license and source of each one are in `data/movies.json` and under each photo on the site.
- **The portrait** (`assets/moon-silhouette.webp`, `assets/portrait`) is a personal photo. Please do not reuse it.
- **Depth maps** (`assets/depth`) are made from the images above and follow the same terms.
