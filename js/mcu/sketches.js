export const STARTER = `// Blinks the light on the board twice a second.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial.println("Hello");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(250);
  digitalWrite(LED_BUILTIN, LOW);
  delay(250);
}
`;

const METER = `// Prints the voltage on one pin, twice a second.
// Wire a knob or a signal between 0 and 3.3 V (5 V on a Nano) to A0.
void setup() {
  Serial.begin(115200);
}

void loop() {
#ifdef __AVR__
  const float top = 5.0, steps = 1023;
#else
  analogReadResolution(12);
  const float top = 3.3, steps = 4095;
#endif
  float volts = analogRead(A0) * top / steps;
  Serial.print(volts, 3);
  Serial.println(" V");
  delay(500);
}
`;

export const DRUMS = `// Drum machine for ESP32. The sounds are worked out 20,000 times a second
// and sent to the analog output on pin 25.
//   IO25 sound    IO27 clock out    IO4 beat light
//   IO34 tempo    IO35 kick tune    IO32 hi-hat length
const int RATE = 20000;

//                    1       2       3       4
const char KICK[]  = "x.....x...x.....";
const char SNARE[] = "....x.......x..x";
const char HAT[]   = "x.x.x.xxx.x.x.x.";

hw_timer_t *timer = NULL;
volatile bool hitKick, hitSnare, hitHat;
volatile float tune = 50, hatFade = 0.997;

float kickPhase, kickSweep, kickLevel, snareLevel, snarePhase, hatLevel, lastNoise;
uint32_t noiseBits = 0x12345678;

float noise() {                      // quick random numbers, -1 to 1
  noiseBits ^= noiseBits << 13;
  noiseBits ^= noiseBits >> 17;
  noiseBits ^= noiseBits << 5;
  return (int32_t)noiseBits / 2147483648.0f;
}

void IRAM_ATTR sample() {
  if (hitKick)  { hitKick = false;  kickLevel = 1; kickSweep = 1; kickPhase = 0; }
  if (hitSnare) { hitSnare = false; snareLevel = 1; }
  if (hitHat)   { hitHat = false;   hatLevel = 1; }

  kickPhase += (tune + 180 * kickSweep) / RATE;
  if (kickPhase >= 1) kickPhase -= 1;
  kickSweep *= 0.9965;
  kickLevel *= 0.99965;
  snarePhase += 190.0 / RATE;
  if (snarePhase >= 1) snarePhase -= 1;
  snareLevel *= 0.9991;
  hatLevel *= hatFade;

  float n = noise();
  float mix = 0.6 * kickLevel * sin(TWO_PI * kickPhase)
            + 0.3 * snareLevel * (0.7 * n + 0.5 * sin(TWO_PI * snarePhase))
            + 0.16 * hatLevel * (n - lastNoise);
  lastNoise = n;
  dacWrite(25, constrain((int)(128 + 120 * mix), 0, 255));
}

int stepNumber = 0;
unsigned long nextStep = 0;

void setup() {
  pinMode(27, OUTPUT);
  pinMode(4, OUTPUT);
  timer = timerBegin(0, 80, true);          // counts microseconds
  timerAttachInterrupt(timer, &sample, true);
  timerAlarmWrite(timer, 1000000 / RATE, true);
  timerAlarmEnable(timer);
}

void loop() {
  int bpm = map(analogRead(34), 0, 4095, 60, 180);
  tune = 35 + analogRead(35) * 45.0 / 4095;
  hatFade = 0.995 + analogRead(32) * 0.0045 / 4095;

  unsigned long now = millis();
  if (now >= nextStep) {
    nextStep = now + 15000 / bpm;           // sixteenth notes
    if (KICK[stepNumber] == 'x')  hitKick = true;
    if (SNARE[stepNumber] == 'x') hitSnare = true;
    if (HAT[stepNumber] == 'x')   hitHat = true;
    digitalWrite(4, stepNumber % 4 == 0);
    digitalWrite(27, HIGH);
    delay(10);
    digitalWrite(27, LOW);
    stepNumber = (stepNumber + 1) % 16;
  }
}
`;

export const QUANT = `// Pitch quantiser for ESP32 with an MCP4822 converter.
// Any voltage from -5 to +5 V comes out as the nearest note of a scale, 1 V per octave.
//   IO34 CV in (scaled to 0-3.3 V)   IO35 scale knob   IO32 transpose knob
//   IO5 CS, IO18 SCK, IO23 SDI of the MCP4822          IO27 trigger out
#include <SPI.h>
const int CS = 5, TRIG = 27;

const int SCALES = 5;
const char *NAMES[SCALES] = {"chromatic", "major", "minor", "minor pentatonic", "octaves"};
//                            C . D . E F . G . A . B
const char *NOTES[SCALES] = {"xxxxxxxxxxxx",
                             "x.x.xx.x.x.x",
                             "x.xx.x.xx.x.",
                             "x..x.x.x..x.",
                             "x..........."};

void dac(int channel, float volts) {        // 0 to 4.095 V
  int v = constrain((int)(volts * 1000 + 0.5), 0, 4095);
  digitalWrite(CS, LOW);
  SPI.transfer16((channel << 15) | 0x1000 | v);
  digitalWrite(CS, HIGH);
}

const float TRIM = -0.008;                  // measure CV OUT and correct any error of your op-amp here

void output(float volts) {                  // the op-amp makes 4 x A - 3 x B
  dac(0, (volts + TRIM + 6.0) / 4.0);
}

int nearestNote(float volts, const char *scale) {
  float wanted = volts * 12;
  int best = 0;
  float distance = 1000;
  for (int n = (int)floor(wanted) - 12; n <= wanted + 12; n++) {
    int inOctave = ((n % 12) + 12) % 12;
    if (scale[inOctave] == 'x' && fabs(n - wanted) < distance) {
      distance = fabs(n - wanted);
      best = n;
    }
  }
  return best;
}

int lastNote = -999, lastScale = -1;

void setup() {
  Serial.begin(115200);
  pinMode(CS, OUTPUT);
  digitalWrite(CS, HIGH);
  pinMode(TRIG, OUTPUT);
  SPI.begin();
  dac(1, 2.0);
}

void loop() {
  float in = analogRead(34) * 10.0 / 4095 - 5.0;
  int scale = min(analogRead(35) * SCALES / 4096, SCALES - 1);
  int shift = analogRead(32) * 25 / 4096 - 12;
  if (scale != lastScale) {
    lastScale = scale;
    Serial.printf("Scale: %s\\n", NAMES[scale]);
  }
  // move only when the input is clearly closer to another note
  if (fabs(in * 12 - (lastNote - shift)) > 0.6) {
    int note = nearestNote(in, NOTES[scale]) + shift;
    if (note != lastNote) {
      lastNote = note;
      output(note / 12.0);
      digitalWrite(TRIG, HIGH);
      delay(20);
      digitalWrite(TRIG, LOW);
    }
  }
  delay(2);
}
`;

export const PICOSEQ = `// Eight-step sequencer for Raspberry Pi Pico or Pico 2.
// A CD4051 lets one analog pin read eight knobs. The pitch voltage is fast PWM,
// smoothed by two resistors and two capacitors, so no converter chip is needed.
//   GP2-GP4 knob select     GP26 knob voltage     GP27 tempo knob
//   GP6-GP13 step lights    GP14 run button       GP16 pitch    GP17 gate
const int KNOB = 26, TEMPO = 27, RUN = 14, PITCH = 16, GATE = 17;
const int SCALE[] = {0, 3, 5, 7, 10};       // minor pentatonic

bool running = true;
int step8 = 7;
unsigned long nextStep = 0, gateOff = 0;

int readKnob(int n) {
  for (int b = 0; b < 3; b++) digitalWrite(2 + b, bitRead(n, b));
  delayMicroseconds(50);
  return analogRead(KNOB);
}

void setPitch(int semitones) {              // full PWM is 5 V, five octaves
  analogWrite(PITCH, (long)semitones * 4095 / 60);
}

void setup() {
  for (int p = 2; p <= 4; p++) pinMode(p, OUTPUT);
  for (int p = 6; p <= 13; p++) pinMode(p, OUTPUT);
  pinMode(GATE, OUTPUT);
  pinMode(RUN, INPUT_PULLUP);
  analogReadResolution(12);
  analogWriteFreq(30000);
  analogWriteResolution(12);
}

void loop() {
  static bool wasDown = false;
  bool down = digitalRead(RUN) == LOW;
  if (down && !wasDown) running = !running;
  wasDown = down;

  unsigned long now = millis();
  if (running && now >= nextStep) {
    int bpm = map(analogRead(TEMPO), 0, 4095, 50, 200);
    unsigned long length = 30000 / bpm;     // eighth notes
    nextStep = now + length;
    gateOff = now + length / 2;

    digitalWrite(6 + step8, LOW);
    step8 = (step8 + 1) % 8;
    digitalWrite(6 + step8, HIGH);

    int note = readKnob(step8) * 15L / 4096;   // three octaves of five notes
    setPitch(note / 5 * 12 + SCALE[note % 5]);
    digitalWrite(GATE, HIGH);
  }
  if (now >= gateOff) digitalWrite(GATE, LOW);
  delay(1);
}
`;

export const EUCLID = `// Euclidean rhythms for Arduino Nano: spreads a number of hits evenly over a number of steps.
//   D2 clock in    D3 rhythm out    D4 the steps in between
//   A0 hits        A1 steps         A2 rotate
const int CLOCK = 2, OUT_A = 3, OUT_B = 4;
volatile bool ticked = false;
int position = 0;

void onClock() {
  ticked = true;
}

bool isHit(int step, int hits, int steps) {
  return (step * hits) % steps < hits;
}

void setup() {
  Serial.begin(115200);
  pinMode(CLOCK, INPUT);
  pinMode(OUT_A, OUTPUT);
  pinMode(OUT_B, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(CLOCK), onClock, RISING);
}

void showPattern(int hits, int steps, int turn) {
  for (int i = 0; i < steps; i++) Serial.print(isHit((i + turn) % steps, hits, steps) ? "x" : ".");
  Serial.println();
}

void loop() {
  static int shown = -1;
  int steps = map(analogRead(A1), 0, 1023, 2, 16);
  int hits = map(analogRead(A0), 0, 1023, 1, steps);
  int turn = map(analogRead(A2), 0, 1023, 0, steps - 1);
  int all = steps * 256 + hits * 16 + turn;
  if (all != shown) {
    shown = all;
    showPattern(hits, steps, turn);
  }
  if (ticked) {
    ticked = false;
    position = (position + 1) % steps;
    int pin = isHit((position + turn) % steps, hits, steps) ? OUT_A : OUT_B;
    digitalWrite(pin, HIGH);
    delay(15);
    digitalWrite(pin, LOW);
  }
}
`;

export const FM = `// FM synth voice for Teensy 4.1. Two sine waves, one bending the other.
//   A0 pitch in (0-5 V through a divider)   pin 2 gate in
//   A1 ratio    A2 depth    A3 decay        pin 5 sound, as fast PWM
const float RATE = 25000;
const float RATIOS[] = {0.5, 1, 1.5, 2, 3, 3.5, 5, 7};
float sine[1024];

IntervalTimer audio;
volatile float stepA = 0, stepB = 0, depth = 0, fade = 0.9999;
volatile bool gate = false;
float phaseA = 0, phaseB = 0, level = 0, bright = 0;

float wave(float phase) {
  return sine[(int)(phase * 1024) & 1023];
}

void sample() {
  phaseB += stepB;
  if (phaseB >= 1) phaseB -= 1;
  phaseA += stepA;
  if (phaseA >= 1) phaseA -= 1;
  if (gate) level += (1 - level) * 0.01;
  else level *= 0.9995;
  bright *= fade;
  float out = level * wave(phaseA + 8 + depth * bright * wave(phaseB));
  analogWrite(5, 2048 + (int)(1900 * out));
}

void setup() {
  for (int i = 0; i < 1024; i++) sine[i] = sin(TWO_PI * i / 1024);
  pinMode(2, INPUT);
  analogReadResolution(12);
  analogWriteResolution(12);
  analogWriteFrequency(5, 36000);
  audio.begin(sample, 1000000 / RATE);
}

void loop() {
  float octaves = analogRead(A0) * 3.3 / 4095 / 0.6;   // the divider passes 60%
  float hz = 65.406 * pow(2, octaves);
  float ratio = RATIOS[analogRead(A1) * 8 / 4096];
  stepA = hz / RATE;
  stepB = hz * ratio / RATE;
  depth = analogRead(A2) * 1.2 / 4095;
  fade = 1 - 0.002 / (1 + analogRead(A3) * 0.02);

  bool now = digitalRead(2);
  if (now && !gate) bright = 1;
  gate = now;
  delay(1);
}
`;

export const SKETCHES = [
  { name: 'Blink', text: 'Flashes the light on any board.', code: STARTER }, { name: 'Voltmeter', text: 'Prints the voltage on A0. Any board.', code: METER },
  { name: 'Drum machine', text: 'ESP32. Kick, snare and hi-hat from its analog output.', code: DRUMS }, { name: 'Pitch quantiser', text: 'ESP32 with an MCP4822.', code: QUANT }, { name: '8-step sequencer', text: 'Pico or Pico 2 with a CD4051.', code: PICOSEQ }, { name: 'Euclidean rhythms', text: 'Arduino Nano.', code: EUCLID }, { name: 'FM voice', text: 'Teensy 4.1.', code: FM },
];
