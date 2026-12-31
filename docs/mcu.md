# Microcontroller boards

The app runs Arduino sketches on five boards, wired into the simulated circuit: ESP32 DevKitC V4, Raspberry Pi Pico, Pico 2, Teensy 4.1 and Arduino Nano. It works the same online and on your computer.

## How it works

A sketch is translated to JavaScript and run in step with the circuit. It is not compiled for the chip, and the chip itself is not emulated. No emulator for the ESP32, RP2350 or Teensy 4.1 that runs in a browser was found, so this is the only way to cover all five boards in a web page.

| File | What it does |
| --- | --- |
| `js/mcu/parse.js` | Reads the C++ that sketches use, including `#define` and `#if` |
| `js/mcu/compile.js` | Checks types and writes JavaScript, with number sizes as on the chip (`int` is 16 bits on the Nano) |
| `js/mcu/machine.js` | Runs it: time, timers, interrupts, tasks, Serial, SPI and the Arduino functions |
| `js/mcu/port.js` | Joins pins to the circuit. A pin that switches within a time step gives its true average, so PWM is exact |
| `js/mcu/boards.js` | Pins, voltages, speeds and special pins of each board |
| `js/mcu/part.js` | Makes a part from a board, with USB power, regulator and reset |
| `js/mcu/sketches.js` | The example sketches |
| `js/ui/code.js` | The Code screen |

A sketch in a circuit file from someone else can only reach the simulated board: every name is prefixed, and only the parsed program is turned into code.

## What works

- **Language:** all number types, arrays, pointers, references, `String`, structs, classes with simple inheritance, enums, function pointers, lambdas, macros. No templates, `new`, operators of your own or exceptions.
- **Pins:** digital, analog in, pull-ups, PWM with frequency and resolution, `tone`, `shiftOut`, `shiftIn`, `pulseIn`, pin interrupts, `Servo`.
- **Time:** `millis`, `micros`, `delay`, `elapsedMillis`.
- **ESP32:** `ledc` (old and new forms), `dacWrite`, `analogReadMilliVolts`, hardware timers, FreeRTOS tasks.
- **Pico:** repeating timers, `setup1` and `loop1`. **Teensy:** `IntervalTimer`. **Nano:** port registers and the TimerOne library.
- **Data:** Serial monitor in and out, SPI to the MCP4822, 74HC595 and 74HC165, `EEPROM` until the power goes off.

## Limits

- **Time is approximate.** Each statement and pin access costs a typical time, not the exact one. `delay`, timers and PWM frequencies are accurate.
- **Pins change once per time step.** That is 5 to 21 microseconds, depending on the detail setting. Faster pulses from `digitalWrite` are stretched to fit. PWM is not affected.
- **Analog inputs are ideal.** A real ESP32 reads less accurately near 0 V and 3.3 V.
- **Not simulated:** Wi-Fi, Bluetooth, USB MIDI, I2C, `Serial1`, displays, the Teensy Audio library, Pico PIO, MicroPython, and timer registers.

## Pinouts

ESP32 is from Espressif's DevKitC V4 guide, and Teensy 4.1 is from PJRC's pin card. ESP32 boards from other makers differ, so check yours before you wire it.

## Ideas for later

- Run real compiled firmware on the Nano and Pico with [avr8js](https://github.com/wokwi/avr8js) and [rp2040js](https://github.com/wokwi/rp2040js) (both MIT).
- MIDI in through a 6N138 on `Serial1`, I2C with a small OLED and an MCP4728.
