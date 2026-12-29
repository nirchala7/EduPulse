import os

import cv2
import numpy as np

try:
    import onnxruntime as ort
except ImportError:
    ort = None

from ml.model import detect_face_regions, get_haar_face_detector


# ONNX model location
BASE_DIR = os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))
)

MODEL_PATH = os.path.join(
    BASE_DIR,
    "models",
    "edupulse_emotion_cnn.onnx"
)


# IMPORTANT: This order must match the Colab training dataset.
FER2013_LABELS = [
    "Angry",
    "Disgust",
    "Fear",
    "Happy",
    "Neutral",
    "Sad",
    "Surprise"
]


ETHICS_DISCLAIMER = (
    "Uncertain facial-expression estimate only. "
    "Facial expressions do NOT prove attention, learning, or engagement. "
    "Results must NOT be used for student identification, grading, "
    "or disciplinary decisions."
)


class FER2013EngagementAnalyzer:

    source_name = "fer2013_cnn_onnx"

    def __init__(self):

        self.model_path = MODEL_PATH
        self._model = None
        self._detector = None

    def _ensure_loaded(self):

        if self._model is None:

            if not os.path.isfile(self.model_path):
                raise FileNotFoundError(
                    f"ONNX model not found: {self.model_path}"
                )

            if ort is not None:
                self._model = ort.InferenceSession(
                    self.model_path,
                    providers=["CPUExecutionProvider"]
                )
                self._engine_name = "ONNX Runtime"
            else:
                self._model = cv2.dnn.readNetFromONNX(self.model_path)
                self._engine_name = "OpenCV DNN (ONNX)"

        if self._detector is None:
            self._detector = get_haar_face_detector()

    def get_status(self):

        try:

            self._ensure_loaded()

            return {
                "model_loaded": True,
                "model_path": os.path.basename(self.model_path),
                "trained_on_fer2013": True,
                "status": "ready",
                "engine": getattr(self, "_engine_name", "ONNX Runtime"),
                "labels": FER2013_LABELS,

                "ethics_safeguards": {
                    "voluntary_consent_required": True,
                    "in_memory_only_no_image_storage": True,
                    "no_facial_recognition_or_identity": True,
                    "no_engagement_inference_from_expression": True,
                    "disclaimer": ETHICS_DISCLAIMER
                }
            }

        except Exception as exc:

            return {
                "model_loaded": False,
                "status": "error",
                "message": str(exc)
            }

    def analyze_frame(
        self,
        frame_bytes: bytes,
        consent_granted: bool = False
    ):

        # Step 1: Validate consent
        if consent_granted is not True:
            raise PermissionError(
                "Voluntary consent is required."
            )

        # Step 2: Validate image
        if not frame_bytes:
            raise ValueError("Empty image payload.")

        # Step 3: Decode image in memory
        np_buffer = np.frombuffer(
            frame_bytes,
            dtype=np.uint8
        )

        bgr_image = cv2.imdecode(
            np_buffer,
            cv2.IMREAD_COLOR
        )

        if bgr_image is None:
            raise ValueError(
                "Invalid image. Provide a PNG or JPEG image."
            )

        # Step 4: Load ONNX model
        self._ensure_loaded()

        # Step 5: Convert to grayscale
        gray_image = cv2.cvtColor(
            bgr_image,
            cv2.COLOR_BGR2GRAY
        )

        # Step 6: Detect face regions
        faces = detect_face_regions(gray_image, self._detector)

        face_estimates = []

        use_ort = ort is not None and isinstance(self._model, ort.InferenceSession)
        input_name = self._model.get_inputs()[0].name if use_ort else None

        # Step 7: Estimate expressions
        for index, (x, y, w, h) in enumerate(
            faces,
            start=1
        ):

            face_roi = gray_image[
                y:y + h,
                x:x + w
            ]

            if face_roi.size == 0:
                continue

            # Resize to CNN input dimensions
            resized = cv2.resize(
                face_roi,
                (48, 48)
            )

            # ONNX expects NHWC, float32, pixel range 0-255.
            # The model performs its own 1/255 rescaling.
            tensor = resized.astype(
                np.float32
            ).reshape(1, 48, 48, 1)

            # ONNX inference (ONNX Runtime or OpenCV DNN fallback)
            if use_ort:
                outputs = self._model.run(
                    None,
                    {input_name: tensor}
                )
                probabilities = outputs[0][0]
            else:
                self._model.setInput(tensor)
                probabilities = self._model.forward()[0]

            if len(probabilities) != len(FER2013_LABELS):
                raise ValueError(
                    "Model output does not match expression labels."
                )

            if not np.all(np.isfinite(probabilities)):
                raise ValueError(
                    "Invalid model output."
                )

            top_index = int(
                np.argmax(probabilities)
            )

            distribution = {
                FER2013_LABELS[i]: round(
                    float(probabilities[i]), 4
                )
                for i in range(len(FER2013_LABELS))
            }

            face_estimates.append({

                "anonymous_region_index": index,

                "estimated_expression": (
                    FER2013_LABELS[top_index]
                ),

                "confidence": round(
                    float(probabilities[top_index]), 4
                ),

                "probabilities": distribution,

                "uncertainty_note": (
                    "Uncertain facial-expression estimate only. "
                    "Not proof of attention, learning, or engagement."
                )
            })

        # Step 8: Return results
        return {

            "faces_detected": len(face_estimates),

            "estimates": face_estimates,

            "trained_on_fer2013": True,

            "model_test_accuracy": 0.5588,

            "evaluation_note": (
                "The reported 55.88% evaluation used the dataset "
                "also used for validation during training. "
                "It is not an independent test result."
            ),

            "engine": "ONNX Runtime",

            "in_memory_only": True,

            "image_stored": False,

            "facial_recognition_performed": False,

            "disclaimer": ETHICS_DISCLAIMER
        }


analyzer_service = FER2013EngagementAnalyzer()