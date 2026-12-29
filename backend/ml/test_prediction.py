import os
import cv2
import numpy as np

from model import FER2013CNN, FER2013_LABELS, DEFAULT_MODEL_PATH

# 1. Load the trained CNN
print("Loading trained CNN...")

model = FER2013CNN(num_classes=len(FER2013_LABELS))

weights = np.load(DEFAULT_MODEL_PATH)

model.load_state_dict({
    key: weights[key]
    for key in weights.files
})

print("CNN loaded successfully!")

# 2. Select a sample image
image_folder = "FER-2013/test/happy"

image_files = [
    f for f in os.listdir(image_folder)
    if f.lower().endswith((".jpg", ".jpeg", ".png"))
]

if not image_files:
    raise SystemExit("No sample images found!")

image_path = os.path.join(image_folder, image_files[0])

# 3. Read and preprocess image
image = cv2.imread(image_path, cv2.IMREAD_GRAYSCALE)

if image is None:
    raise SystemExit("Unable to read sample image!")

image = cv2.resize(image, (48, 48))

image = image.astype(np.float32)
image = (image / 255.0 - 0.5) / 0.5

image = image[np.newaxis, np.newaxis, :, :]

# 4. Predict expression
print("\nAnalyzing sample image...")

probabilities = model.predict_proba(image)

predicted_index = np.argmax(probabilities[0])

predicted_label = FER2013_LABELS[predicted_index]

confidence = probabilities[0][predicted_index] * 100

# 5. Display results
print("\n========== CNN PREDICTION ==========")

print("Actual folder label: Happy")
print("Predicted expression:", predicted_label)
print(f"Model confidence: {confidence:.2f}%")

print("====================================")