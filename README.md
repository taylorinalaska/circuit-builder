# Circuit Builder

Design analog synth circuits on a virtual breadboard or as a schematic, hear them live, and measure them with a multimeter, oscilloscope and spectrum view.

**Try it:** https://taylorinalaska.github.io/circuit-builder/

Press **Open** for two step-by-step tutorials and 41 example circuits, from an LED and a resistor to an ESP32 drum machine. The circuits under Learn the basics each teach one idea and suggest things to try. Find parts by name, by use or by value: type `10k` or `filter`. Right-click any pin to add a scope probe, a ground or a label there. Press **More**, then **Diagram**, to turn whatever you have built into a clean schematic that you can save or print.

Press **Panel** to design a Eurorack front panel from the parts in your circuit, then play it: turn the knobs, flip the switches and patch cables to the test gear: a clock, keys, an LFO and a ready-made voice. **Modules** adds a simple 4-step sequencer, VCO, envelope or VCA beside it, or hides any of them. Save it as a real-size SVG or a PNG.

Press **Code** to write an Arduino sketch for an ESP32, Raspberry Pi Pico or Pico 2, Teensy 4.1 or Arduino Nano in your circuit. The sketch reads and drives the simulated pins, and has a serial monitor. It is run directly, not compiled for the chip, so timing is close but not exact.

The sequencer and CV chips, and how each pinout was checked, are listed in [docs/chips.md](docs/chips.md). How the boards work, and what they cannot do, is in [docs/mcu.md](docs/mcu.md).

## Run it on your computer

Needs [Node.js](https://nodejs.org) 22 or newer, and nothing else. On Windows, double-click `Start Circuit Builder.bat`. Elsewhere, run `node server.mjs` and open http://localhost:4173.

To get the files, press **Code**, then **Download ZIP** at the top of the GitHub page and unpack it. The local version saves circuits as files in `projects/`. The online version saves them in your browser.

## Tests

`npm test`

## Limits

Parts are close to ideal: noise, part-to-part variation and temperature drift are mostly not simulated. Check pinouts against the datasheet for the exact part you buy before you solder.

## Example drawings

The larger examples in `js/examples.js` only say which pins are joined. `node tools/layout.mjs seq8` places the parts of one example, draws its wires and saves the result in `js/layouts.js`; without a name it redoes them all (about 40 seconds). Run it after changing the parts or connections of such an example. The tests check that the drawn wires match and that examples use wires, not net labels.
