# Circuit Builder

Design analog synth circuits on a virtual breadboard or as a schematic, hear them live, and measure them with a multimeter, oscilloscope and spectrum view.

**Try it:** https://taylorinalaska.github.io/circuit-builder/

Press **Open** for 21 example circuits, from an LED and a resistor to a voltage-controlled filter. Press **Diagram** to turn whatever you have built into a clean schematic that you can save or print.

## Run it on your computer

Needs [Node.js](https://nodejs.org) 22 or newer, and nothing else. On Windows, double-click `Start Circuit Builder.bat`. Elsewhere, run `node server.mjs` and open http://localhost:4173.

The local version saves circuits as files in `projects/`. The online version saves them in your browser.

## Tests

`npm test`

## Limits

Parts are close to ideal: noise, part-to-part variation and temperature drift are mostly not simulated. Check pinouts against the datasheet for the exact part you buy before you solder.
