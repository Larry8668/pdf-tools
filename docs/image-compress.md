# Compress an image

Create a smaller image copy. The original image is not modified.

```bash
file-kit image-compress photo.png --quality 75 -o photo.jpg
```

Optional: cap dimensions while compressing:

```bash
file-kit image-compress photo.png --quality 70 --max-width 1600 --max-height 1600 -o photo.jpg
```

JPEG and WebP use `--quality` (default 75). PNG output is lossless and only packed more tightly.

All options: `file-kit help image-compress`. Back to the [README](../README.md).
