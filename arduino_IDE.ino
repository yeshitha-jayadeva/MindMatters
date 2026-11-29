const int rightPin = A0;
const int leftPin = A1;
const int threshold = 500;

void setup() {
  Serial.begin(9600);
  pinMode(rightPin, INPUT_PULLUP);
  pinMode(leftPin, INPUT_PULLUP);
}

void loop() {
  bool rightCovered = analogRead(rightPin) > threshold;
  bool leftCovered = analogRead(leftPin) > threshold;

  Serial.print("r: ");
  Serial.print(rightCovered ? "true" : "false");
  Serial.print(" | l: ");
  Serial.println(leftCovered ? "true" : "false");
  
  delay(100);
}