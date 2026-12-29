from pathlib import Path
import cv2
import numpy as np
import onnxruntime as ort
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix

root = Path("ml/FER-2013/test")
labels = ["Angry", "Disgust", "Fear", "Happy", "Neutral", "Sad", "Surprise"]

session = ort.InferenceSession(
    "models/edupulse_emotion_cnn.onnx",
    providers=["CPUExecutionProvider"]
)
input_name = session.get_inputs()[0].name

actual = []
predicted = []

for index, label in enumerate(labels):
    folder = root / label.lower()

    for path in folder.glob("*"):
        image = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        if image is None:
            continue

        image = cv2.resize(image, (48, 48))
        tensor = image.astype(np.float32).reshape(1, 48, 48, 1)

        output = session.run(None, {input_name: tensor})[0][0]

        actual.append(index)
        predicted.append(int(np.argmax(output)))

print("\nTest images evaluated:", len(actual))
print("Test accuracy:", round(accuracy_score(actual, predicted) * 100, 2), "%")
print("\nClassification report:")
print(classification_report(actual, predicted, target_names=labels, zero_division=0))
print("Confusion matrix:")
print(confusion_matrix(actual, predicted))
