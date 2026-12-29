import argparse
import csv
import json
import os
import sys
import time
from datetime import datetime, timezone

import cv2
import numpy as np

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(CURRENT_DIR)

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from ml.model import (
    DEFAULT_METADATA_PATH,
    DEFAULT_MODEL_PATH,
    FER2013CNN,
    FER2013_LABELS,
)


# --------------------------------------------------
# IMAGE NORMALIZATION
# --------------------------------------------------

def normalize_batch(images, augment=False):
    batch = images.astype(np.float32)

    if augment:
        for i in range(batch.shape[0]):
            if np.random.rand() < 0.5:
                batch[i] = np.fliplr(batch[i])

            if np.random.rand() < 0.4:
                batch[i] = np.clip(
                    batch[i] * np.random.uniform(0.9, 1.1),
                    0,
                    255
                )

    batch = (batch / 255.0 - 0.5) / 0.5

    return batch[:, np.newaxis, :, :]


# --------------------------------------------------
# LOAD DIRECTORY DATASET
# --------------------------------------------------

def load_fer2013_directory(data_dir):

    label_map = {
        name.lower(): idx
        for idx, name in enumerate(FER2013_LABELS)
    }

    def read_split(split_name):

        split_dir = os.path.join(data_dir, split_name)

        images = []
        labels = []

        print(f"\nLoading {split_name} dataset...", flush=True)

        if not os.path.isdir(split_dir):
            print(f"Folder not found: {split_dir}", flush=True)

            return (
                np.empty((0, 48, 48), dtype=np.uint8),
                np.empty((0,), dtype=np.int64)
            )

        for folder in FER2013_LABELS:

            class_dir = os.path.join(split_dir, folder.lower())

            if not os.path.isdir(class_dir):
                print(f"Skipping missing folder: {folder}", flush=True)
                continue

            class_files = sorted(os.listdir(class_dir))

            class_count = 0

            print(
                f"Loading {folder}: {len(class_files)} files",
                flush=True
            )

            for filename in class_files:

                file_path = os.path.join(class_dir, filename)

                if not filename.lower().endswith(
                    (".jpg", ".jpeg", ".png", ".bmp")
                ):
                    continue

                img = cv2.imread(
                    file_path,
                    cv2.IMREAD_GRAYSCALE
                )

                if img is None:
                    continue

                if img.shape != (48, 48):
                    img = cv2.resize(
                        img,
                        (48, 48),
                        interpolation=cv2.INTER_AREA
                    )

                images.append(img)
                labels.append(label_map[folder.lower()])

                class_count += 1

                if class_count % 500 == 0:
                    print(
                        f"  {folder}: {class_count} images loaded",
                        flush=True
                    )

            print(
                f"  Completed {folder}: {class_count} images",
                flush=True
            )

        print(
            f"{split_name} loading completed: {len(images)} images",
            flush=True
        )

        return (
            np.array(images, dtype=np.uint8),
            np.array(labels, dtype=np.int64)
        )

    train_images, train_labels = read_split("train")
    test_images, test_labels = read_split("test")

    # Create validation split from training images.
    print("\nPreparing validation dataset...", flush=True)

    if len(train_labels) > 0:

        validation_size = max(
            1,
            int(0.15 * len(train_labels))
        )

        indices = np.random.permutation(len(train_labels))

        validation_indices = indices[:validation_size]
        training_indices = indices[validation_size:]

        validation_images = train_images[validation_indices]
        validation_labels = train_labels[validation_indices]

        train_images = train_images[training_indices]
        train_labels = train_labels[training_indices]

    else:

        validation_images = np.empty(
            (0, 48, 48),
            dtype=np.uint8
        )

        validation_labels = np.empty(
            (0,),
            dtype=np.int64
        )

    print("\nDataset summary:", flush=True)
    print(f"Training images:   {len(train_labels)}", flush=True)
    print(f"Validation images: {len(validation_labels)}", flush=True)
    print(f"Testing images:    {len(test_labels)}", flush=True)

    return {
        "Training": (train_images, train_labels),
        "PublicTest": (validation_images, validation_labels),
        "PrivateTest": (test_images, test_labels)
    }


# --------------------------------------------------
# LOAD CSV DATASET
# --------------------------------------------------

def load_fer2013_csv(csv_path):

    splits = {
        "Training": ([], []),
        "PublicTest": ([], []),
        "PrivateTest": ([], [])
    }

    print("\nLoading FER-2013 CSV dataset...", flush=True)

    with open(csv_path, "r", encoding="utf-8") as file:

        reader = csv.DictReader(file)

        for count, row in enumerate(reader, start=1):

            usage = row.get("Usage", "Training").strip()

            emotion = int(row["emotion"])

            pixels = np.fromstring(
                row["pixels"],
                dtype=np.uint8,
                sep=" "
            ).reshape(48, 48)

            target = splits.get(
                usage,
                splits["Training"]
            )

            target[0].append(pixels)
            target[1].append(emotion)

            if count % 10000 == 0:
                print(
                    f"Loaded {count} CSV records",
                    flush=True
                )

    result = {}

    for name, (images, labels) in splits.items():

        result[name] = (
            np.array(images, dtype=np.uint8),
            np.array(labels, dtype=np.int64)
        )

        print(
            f"{name}: {len(labels)} images",
            flush=True
        )

    return result


# --------------------------------------------------
# LIMIT DATASET FOR QUICK TESTING
# --------------------------------------------------

def limit_dataset(images, labels, maximum):

    if maximum <= 0 or len(labels) <= maximum:
        return images, labels

    indices = np.random.permutation(len(labels))[:maximum]

    return images[indices], labels[indices]


# --------------------------------------------------
# MODEL EVALUATION
# --------------------------------------------------

def evaluate_model(model, images, labels, batch_size):

    if len(labels) == 0:
        return 0.0, 0.0

    total_loss = 0.0
    correct = 0
    total = len(labels)

    for start in range(0, total, batch_size):

        end = min(total, start + batch_size)

        xb = normalize_batch(
            images[start:end],
            augment=False
        )

        yb = labels[start:end]

        probabilities = model.predict_proba(xb)

        loss = -np.sum(
            np.log(
                probabilities[
                    np.arange(len(yb)),
                    yb
                ] + 1e-8
            )
        )

        total_loss += float(loss)

        predictions = np.argmax(
            probabilities,
            axis=1
        )

        correct += int(
            np.sum(predictions == yb)
        )

    return (
        total_loss / total,
        correct / total
    )


# --------------------------------------------------
# SAVE MODEL
# --------------------------------------------------

def save_artifacts(model, metadata):

    model_directory = os.path.dirname(DEFAULT_MODEL_PATH)
    metadata_directory = os.path.dirname(DEFAULT_METADATA_PATH)

    if model_directory:
        os.makedirs(model_directory, exist_ok=True)

    if metadata_directory:
        os.makedirs(metadata_directory, exist_ok=True)

    np.savez(
        DEFAULT_MODEL_PATH,
        **model.state_dict()
    )

    with open(
        DEFAULT_METADATA_PATH,
        "w",
        encoding="utf-8"
    ) as file:

        json.dump(
            metadata,
            file,
            indent=2
        )

    print("\nModel saved successfully!", flush=True)
    print(f"Weights: {DEFAULT_MODEL_PATH}", flush=True)
    print(f"Metadata: {DEFAULT_METADATA_PATH}", flush=True)


# --------------------------------------------------
# MAIN TRAINING FUNCTION
# --------------------------------------------------

def main():

    parser = argparse.ArgumentParser(
        description="EduPulse FER-2013 CNN Training"
    )

    parser.add_argument("--csv-path", type=str, default=None)

    parser.add_argument("--data-dir", type=str, default=None)

    parser.add_argument("--epochs", type=int, default=1)

    parser.add_argument("--batch-size", type=int, default=32)

    parser.add_argument("--lr", type=float, default=0.01)

    parser.add_argument(
        "--max-train-samples",
        type=int,
        default=0
    )

    parser.add_argument(
        "--max-val-samples",
        type=int,
        default=0
    )

    parser.add_argument(
        "--max-test-samples",
        type=int,
        default=0
    )

    parser.add_argument(
        "--progress-every",
        type=int,
        default=10
    )

    parser.add_argument(
        "--init-baseline",
        action="store_true"
    )

    args = parser.parse_args()

    if args.epochs < 1 or args.batch_size < 1:
        raise SystemExit("Epochs and batch size must be positive.")

    np.random.seed(42)

    print("\n====================================", flush=True)
    print("       EDUPULSE CNN TRAINING", flush=True)
    print("====================================", flush=True)

    print("\nInitializing CNN model...", flush=True)

    model = FER2013CNN(
        num_classes=len(FER2013_LABELS)
    )

    # Baseline initialization mode.
    if args.init_baseline:

        metadata = {
            "model_name": "FER2013CNN",
            "engine": "numpy+opencv",
            "labels": FER2013_LABELS,
            "trained_on_fer2013": False,
            "status": "baseline_untrained_weights",
            "saved_at": datetime.now(timezone.utc).isoformat()
        }

        save_artifacts(model, metadata)

        return

    # Load dataset.
    if args.csv_path:

        splits = load_fer2013_csv(args.csv_path)

        source_desc = f"csv:{args.csv_path}"

    elif args.data_dir:

        splits = load_fer2013_directory(args.data_dir)

        source_desc = f"dir:{args.data_dir}"

    else:

        raise SystemExit(
            "Provide --csv-path, --data-dir, or --init-baseline."
        )

    train_images, train_labels = splits["Training"]

    val_images, val_labels = splits["PublicTest"]

    test_images, test_labels = splits["PrivateTest"]

    if len(train_labels) == 0:
        raise SystemExit("No training images found.")

    # Optional smaller dataset for testing.
    train_images, train_labels = limit_dataset(
        train_images,
        train_labels,
        args.max_train_samples
    )

    val_images, val_labels = limit_dataset(
        val_images,
        val_labels,
        args.max_val_samples
    )

    test_images, test_labels = limit_dataset(
        test_images,
        test_labels,
        args.max_test_samples
    )

    print("\nFinal dataset sizes:", flush=True)
    print(f"Training:   {len(train_labels)}", flush=True)
    print(f"Validation: {len(val_labels)}", flush=True)
    print(f"Testing:    {len(test_labels)}", flush=True)

    best_val_acc = -1.0
    best_weights = None

    total_training = len(train_labels)

    # Training loop.
    for epoch in range(1, args.epochs + 1):

        print(
            f"\n========== EPOCH {epoch}/{args.epochs} ==========",
            flush=True
        )

        epoch_start = time.time()

        indices = np.random.permutation(total_training)

        running_loss = 0.0
        running_correct = 0

        total_batches = (
            total_training + args.batch_size - 1
        ) // args.batch_size

        for batch_number, start in enumerate(
            range(0, total_training, args.batch_size),
            start=1
        ):

            end = min(
                total_training,
                start + args.batch_size
            )

            batch_indices = indices[start:end]

            xb = normalize_batch(
                train_images[batch_indices],
                augment=True
            )

            yb = train_labels[batch_indices]

            loss, accuracy = model.train_step(
                xb,
                yb,
                lr=args.lr
            )

            running_loss += loss * len(yb)

            running_correct += int(
                round(accuracy * len(yb))
            )

            if (
                batch_number % args.progress_every == 0
                or batch_number == total_batches
            ):

                print(
                    f"Batch {batch_number}/{total_batches} | "
                    f"Loss: {loss:.4f} | "
                    f"Accuracy: {accuracy * 100:.2f}%",
                    flush=True
                )

        train_loss = running_loss / total_training

        train_accuracy = running_correct / total_training

        print("\nEvaluating validation dataset...", flush=True)

        val_loss, val_accuracy = evaluate_model(
            model,
            val_images,
            val_labels,
            args.batch_size
        )

        elapsed = time.time() - epoch_start

        print("\nEpoch Results:", flush=True)

        print(
            f"Training Loss: {train_loss:.4f}",
            flush=True
        )

        print(
            f"Training Accuracy: {train_accuracy * 100:.2f}%",
            flush=True
        )

        print(
            f"Validation Loss: {val_loss:.4f}",
            flush=True
        )

        print(
            f"Validation Accuracy: {val_accuracy * 100:.2f}%",
            flush=True
        )

        print(
            f"Time Taken: {elapsed:.2f} seconds",
            flush=True
        )

        if val_accuracy >= best_val_acc:

            best_val_acc = val_accuracy

            best_weights = {
                key: value.copy()
                for key, value in model.state_dict().items()
            }

    # Restore best weights.
    if best_weights is not None:

        model.load_state_dict(best_weights)

    # Final testing.
    print("\nEvaluating test dataset...", flush=True)

    test_loss, test_accuracy = evaluate_model(
        model,
        test_images,
        test_labels,
        args.batch_size
    )

    print(f"\nTest Loss: {test_loss:.4f}", flush=True)

    print(
        f"Test Accuracy: {test_accuracy * 100:.2f}%",
        flush=True
    )

    # Save metadata.
    metadata = {
        "model_name": "FER2013CNN",
        "engine": "numpy+opencv",
        "labels": FER2013_LABELS,
        "trained_on_fer2013": True,
        "dataset_source": source_desc,
        "train_samples": int(len(train_labels)),
        "val_samples": int(len(val_labels)),
        "test_samples": int(len(test_labels)),
        "best_val_accuracy": round(float(best_val_acc), 4),
        "test_accuracy": round(float(test_accuracy), 4),
        "epochs": args.epochs,
        "saved_at": datetime.now(timezone.utc).isoformat()
    }

    save_artifacts(model, metadata)

    print("\n====================================", flush=True)
    print("       TRAINING COMPLETED", flush=True)
    print("====================================", flush=True)


if __name__ == "__main__":
    main()