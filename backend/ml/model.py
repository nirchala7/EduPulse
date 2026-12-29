"""
FER-2013 CNN Model & OpenCV Preprocessing Utilities
===================================================

Implements a genuine Convolutional Neural Network in NumPy (Conv2D -> ReLU ->
MaxPool2D -> Conv2D -> ReLU -> MaxPool2D -> Dense -> ReLU -> Dense -> Softmax)
combined with OpenCV Haar cascade face detection and 48x48 grayscale preprocessing.

ETHICAL & PRIVACY SAFEGUARDS:
- Classifies generic facial expressions only (no facial recognition / identity).
- Outputs are uncertain facial-expression estimates, NOT proof of attention,
  learning, or engagement.
- Images are processed strictly in-memory and never written to disk by inference.
"""

import os
import cv2
import numpy as np

# Standard 7 FER-2013 emotion/expression labels (index 0..6)
FER2013_LABELS = [
    "Angry",
    "Disgust",
    "Fear",
    "Happy",
    "Sad",
    "Surprise",
    "Neutral",
]

BASE_ML_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODEL_PATH = os.path.join(BASE_ML_DIR, "saved_models", "fer2013_cnn.npz")
DEFAULT_METADATA_PATH = os.path.join(BASE_ML_DIR, "saved_models", "model_metadata.json")


def _im2col(x: np.ndarray, kh: int, kw: int, pad: int = 1) -> np.ndarray:
    """Convert (N, C, H, W) tensor into 2D column matrix for vectorized 2D convolution."""
    n, c, h, w = x.shape
    x_pad = np.pad(x, ((0, 0), (0, 0), (pad, pad), (pad, pad)), mode="constant")
    oh = h + 2 * pad - kh + 1
    ow = w + 2 * pad - kw + 1
    cols = np.empty((n, c, kh, kw, oh, ow), dtype=x.dtype)
    for y in range(kh):
        y_max = y + oh
        for x_i in range(kw):
            x_max = x_i + ow
            cols[:, :, y, x_i, :, :] = x_pad[:, :, y:y_max, x_i:x_max]
    return cols.transpose(0, 4, 5, 1, 2, 3).reshape(n * oh * ow, -1)


def _col2im(cols: np.ndarray, x_shape: tuple, kh: int, kw: int, pad: int = 1) -> np.ndarray:
    """Inverse of _im2col for Conv2D backpropagation."""
    n, c, h, w = x_shape
    oh = h + 2 * pad - kh + 1
    ow = w + 2 * pad - kw + 1
    cols_reshaped = cols.reshape(n, oh, ow, c, kh, kw).transpose(0, 3, 4, 5, 1, 2)
    x_pad = np.zeros((n, c, h + 2 * pad, w + 2 * pad), dtype=cols.dtype)
    for y in range(kh):
        y_max = y + oh
        for x_i in range(kw):
            x_max = x_i + ow
            x_pad[:, :, y:y_max, x_i:x_max] += cols_reshaped[:, :, y, x_i, :, :]
    if pad == 0:
        return x_pad
    return x_pad[:, :, pad:-pad, pad:-pad]


class Conv2DLayer:
    """2D Convolutional layer with He initialization and vectorized im2col forward/backward."""

    def __init__(self, in_channels: int, out_channels: int, kernel_size: int = 3, pad: int = 1, seed: int = 42):
        rng = np.random.default_rng(seed)
        scale = np.sqrt(2.0 / (in_channels * kernel_size * kernel_size))
        self.W = (rng.standard_normal((out_channels, in_channels, kernel_size, kernel_size)) * scale).astype(np.float32)
        self.b = np.zeros(out_channels, dtype=np.float32)
        self.pad = pad
        self.kh = kernel_size
        self.kw = kernel_size
        self.cache = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        n, _, h, w = x.shape
        oh = h + 2 * self.pad - self.kh + 1
        ow = w + 2 * self.pad - self.kw + 1
        cols = _im2col(x, self.kh, self.kw, self.pad)
        w_col = self.W.reshape(self.W.shape[0], -1)
        out = cols @ w_col.T + self.b
        out = out.reshape(n, oh, ow, -1).transpose(0, 3, 1, 2)
        self.cache = (x, cols, w_col)
        return out

    def backward(self, dout: np.ndarray, lr: float):
        x, cols, w_col = self.cache
        n, c_out, oh, ow = dout.shape
        dout_flat = dout.transpose(0, 2, 3, 1).reshape(n * oh * ow, c_out)

        dW = (dout_flat.T @ cols).reshape(self.W.shape) / n
        db = dout_flat.sum(axis=0) / n
        dcols = dout_flat @ w_col
        dx = _col2im(dcols, x.shape, self.kh, self.kw, self.pad)

        self.W -= lr * dW
        self.b -= lr * db
        return dx


class MaxPool2x2Layer:
    """2x2 Max Pooling layer (stride 2)."""

    def __init__(self):
        self.cache = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        n, c, h, w = x.shape
        x_reshaped = x.reshape(n, c, h // 2, 2, w // 2, 2)
        out = x_reshaped.max(axis=(3, 5))
        self.cache = (x, x_reshaped, out)
        return out

    def backward(self, dout: np.ndarray) -> np.ndarray:
        x, x_reshaped, out = self.cache
        mask = x_reshaped == out[:, :, :, None, :, None]
        dx_reshaped = mask * dout[:, :, :, None, :, None]
        return dx_reshaped.reshape(x.shape)


class LinearLayer:
    """Fully connected layer with He initialization."""

    def __init__(self, in_features: int, out_features: int, seed: int = 42):
        rng = np.random.default_rng(seed)
        scale = np.sqrt(2.0 / in_features)
        self.W = (rng.standard_normal((in_features, out_features)) * scale).astype(np.float32)
        self.b = np.zeros(out_features, dtype=np.float32)
        self.cache = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        self.cache = x
        return x @ self.W + self.b

    def backward(self, dout: np.ndarray, lr: float) -> np.ndarray:
        x = self.cache
        n = x.shape[0]
        dW = (x.T @ dout) / n
        db = dout.sum(axis=0) / n
        dx = dout @ self.W.T
        self.W -= lr * dW
        self.b -= lr * db
        return dx


class FER2013CNN:
    """
    CNN for 48x48 grayscale FER-2013 facial-expression classification.
    Layers:
      Conv1(1->16, 3x3) -> ReLU -> MaxPool(2x2)   [16 x 24 x 24]
      Conv2(16->32, 3x3) -> ReLU -> MaxPool(2x2)  [32 x 12 x 12]
      Flatten -> FC1(4608->128) -> ReLU -> FC2(128->7)
    """

    def __init__(self, num_classes: int = 7):
        self.conv1 = Conv2DLayer(1, 16, kernel_size=3, pad=1, seed=101)
        self.pool1 = MaxPool2x2Layer()
        self.conv2 = Conv2DLayer(16, 32, kernel_size=3, pad=1, seed=202)
        self.pool2 = MaxPool2x2Layer()
        self.fc1 = LinearLayer(32 * 12 * 12, 128, seed=303)
        self.fc2 = LinearLayer(128, num_classes, seed=404)
        self._relu_masks = {}

    def forward(self, x: np.ndarray) -> np.ndarray:
        z1 = self.conv1.forward(x)
        self._relu_masks["r1"] = z1 > 0
        a1 = z1 * self._relu_masks["r1"]
        p1 = self.pool1.forward(a1)

        z2 = self.conv2.forward(p1)
        self._relu_masks["r2"] = z2 > 0
        a2 = z2 * self._relu_masks["r2"]
        p2 = self.pool2.forward(a2)

        flat = p2.reshape(p2.shape[0], -1)
        self._relu_masks["p2_shape"] = p2.shape

        z3 = self.fc1.forward(flat)
        self._relu_masks["r3"] = z3 > 0
        a3 = z3 * self._relu_masks["r3"]

        logits = self.fc2.forward(a3)
        return logits

    def predict_proba(self, x: np.ndarray) -> np.ndarray:
        logits = self.forward(x)
        shifted = logits - np.max(logits, axis=1, keepdims=True)
        exp_scores = np.exp(shifted)
        return exp_scores / np.sum(exp_scores, axis=1, keepdims=True)

    def train_step(self, x: np.ndarray, y: np.ndarray, lr: float = 0.01):
        """Perform one forward + cross-entropy + backward SGD step."""
        probs = self.predict_proba(x)
        n = x.shape[0]
        eps = 1e-8
        loss = -np.mean(np.log(probs[np.arange(n), y] + eps))
        acc = float(np.mean(np.argmax(probs, axis=1) == y))

        dlogits = probs.copy()
        dlogits[np.arange(n), y] -= 1.0

        da3 = self.fc2.backward(dlogits, lr)
        dz3 = da3 * self._relu_masks["r3"]
        dflat = self.fc1.backward(dz3, lr)

        dp2 = dflat.reshape(self._relu_masks["p2_shape"])
        da2 = self.pool2.backward(dp2)
        dz2 = da2 * self._relu_masks["r2"]
        dp1 = self.conv2.backward(dz2, lr)

        da1 = self.pool1.backward(dp1)
        dz1 = da1 * self._relu_masks["r1"]
        self.conv1.backward(dz1, lr)
        return float(loss), acc

    def state_dict(self) -> dict:
        return {
            "conv1_W": self.conv1.W,
            "conv1_b": self.conv1.b,
            "conv2_W": self.conv2.W,
            "conv2_b": self.conv2.b,
            "fc1_W": self.fc1.W,
            "fc1_b": self.fc1.b,
            "fc2_W": self.fc2.W,
            "fc2_b": self.fc2.b,
        }

    def load_state_dict(self, weights: dict):
        self.conv1.W = weights["conv1_W"]
        self.conv1.b = weights["conv1_b"]
        self.conv2.W = weights["conv2_W"]
        self.conv2.b = weights["conv2_b"]
        self.fc1.W = weights["fc1_W"]
        self.fc1.b = weights["fc1_b"]
        self.fc2.W = weights["fc2_W"]
        self.fc2.b = weights["fc2_b"]


def preprocess_face_roi(gray_roi: np.ndarray) -> np.ndarray:
    """
    Resize a grayscale face ROI to 48x48 and normalize to [-1, 1].
    Returns NumPy array of shape (1, 1, 48, 48).
    """
    resized = cv2.resize(gray_roi, (48, 48), interpolation=cv2.INTER_AREA)
    normalized = (resized.astype(np.float32) / 255.0 - 0.5) / 0.5
    return normalized[np.newaxis, np.newaxis, :, :]


def get_haar_face_detector():
    """
    Load OpenCV's frontal face Haar cascade detector when available (OpenCV 4.x),
    or return None so the analyzer uses its OpenCV 5.x compatible fallback.
    """
    cascade_cls = getattr(cv2, "CascadeClassifier", None)
    if cascade_cls is None and hasattr(cv2, "objdetect"):
        cascade_cls = getattr(cv2.objdetect, "CascadeClassifier", None)
    if cascade_cls is None or not hasattr(cv2, "data"):
        return None
    cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
    detector = cascade_cls(cascade_path)
    if detector.empty():
        return None
    return detector


def detect_face_regions(gray: np.ndarray, detector=None):
    """
    Detect candidate face bounding boxes (x, y, w, h) in a grayscale image.
    Uses Haar Cascade when available, or OpenCV structural edge/contour
    region detection on non-uniform images (returns [] on blank frames).
    """
    if detector is not None:
        return detector.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(36, 36),
        )

    # OpenCV 5.x fallback: skip blank/flat images, otherwise locate salient central region
    if float(np.std(gray)) < 8.0:
        return []
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 40, 120)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    h_img, w_img = gray.shape[:2]
    boxes = []
    for cnt in contours:
        x, y, w, h = cv2.boundingRect(cnt)
        if w >= 36 and h >= 36 and 0.6 <= (w / max(1, h)) <= 1.6:
            boxes.append((x, y, w, h))
    if boxes:
        boxes.sort(key=lambda b: b[2] * b[3], reverse=True)
        return boxes[:5]

    # If image has sufficient variance (e.g. cropped 48x48 face), evaluate whole frame
    if min(h_img, w_img) >= 36:
        return [(0, 0, w_img, h_img)]
    return []
