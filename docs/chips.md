# Sequencer and CV chips

"Datasheet" means every pin number was read from the maker's datasheet. "Memory" means the pin numbers have not been checked against one yet, so compare them before you solder.

| Part | Job in a synth | Pins |
| --- | --- | --- |
| CD4022 | 8-step counter with one output per step | Datasheet |
| CD4029, CD4510, CD4516 | Up/down counters, for sequencers that run backwards | Datasheet |
| CD4518, CD4520 | Dual counters and clock dividers | Datasheet |
| CD4060 | Oscillator with 14 stages of division | Datasheet |
| CD4028 | Count to one-of-ten, for step lights and gates | Datasheet |
| CD4094, CD4021 | Shift registers, for random loops and trigger patterns | Datasheet |
| 74HC165 | Shift register that reads eight switches | Datasheet |
| CD4042, CD4043, CD40174, CD40175 | Latches and flip-flops | Datasheet |
| CD4027 | JK flip-flops | Datasheet, partly unreadable: clock, set and reset pins confirmed, the rest from memory |
| CD4002, 4012, 4023, 4025, 4072, 4073, 4075, 4082 | Gates with three and four inputs | Datasheet |
| CD4077, 74HC14, 74HC138 | XNOR gates, Schmitt inverters, decoder | Memory |
| CD4538 | One-shot: trigger to gate and gate to trigger | Memory |
| CD4046 | Voltage-controlled oscillator and phase-locked loop | Datasheet |
| CD4067 | 16-way selector | Datasheet for A, INH, VDD and on-resistance; the rest from memory |
| DG408, DG409 | Selectors that pass ±10 V CV | Datasheet |
| DG411, DG412, DG413 | Switches that pass ±10 V CV | Memory |
| DAC0800 | 8-bit number to voltage | Memory |
| MCP4822 | Accurate pitch CV from a microcontroller | Datasheet |
| AD633 | Multiplier: ring modulator and VCA | Memory |
| REF01, REF02, LM4040 | Steady reference voltages | Memory |
| ULN2803, 6N138 | LED and relay driver, MIDI input | Memory |
| TL082, TL084, OPA2172, OPA4172, LT1013, MCP6004 | Op-amps, several chosen for accurate CV | Standard dual and quad op-amp layout |

Also new: a 3.5 mm jack with a switch contact, an 8-way rotary switch and an on-off-on switch.

Not included because no datasheet pinout was confirmed: THAT340, CEM3360, SSM2044, SSI2140.

## Where the choice of chips came from

- [CMOS chips for Lunetta synths](https://djjondent.blogspot.com/2017/08/cmos-useful-chips-for-lunetta-synths.html)
- [Pugix: a sequencer built on the CD4029](https://pugix.com/beers-4029-diy/)
- [Hackaday: Taming the Wild Shift Register](https://hackaday.com/2015/05/04/logic-noise-taming-the-wild-shift-register) and [Sequencing in Silicon](https://hackaday.com/2015/04/24/logic-noise-sequencing-in-silicon)
- [ModWiggler](https://www.modwiggler.com/forum/viewtopic.php?t=95908) and [electro-music](http://electro-music.com/forum/topic-65656-50.html) forum threads
- [Sequence dancing](https://gr33nonline.wordpress.com/2018/04/22/sequence-dancing/)
- [Music Thing Turing Machine](https://github.com/TomWhitwell/TuringMachine), the idea behind the random looping example

Reddit could not be opened with the tools used here, so none of this comes from there.
