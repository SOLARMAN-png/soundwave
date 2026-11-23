import multer from "multer";
import type { RequestHandler } from "express";

const allowedImageTypes = new Set(["image/avif", "image/jpeg", "image/png", "image/webp"]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!allowedImageTypes.has(file.mimetype)) {
      callback(new Error("Choose a JPEG, PNG, WebP, or AVIF image"));
      return;
    }
    callback(null, true);
  },
});

export const playlistCoverUpload: RequestHandler = (request, response, next) => {
  upload.single("cover")(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      response.status(413).json({ error: "Cover image must be 5 MB or smaller" });
      return;
    }
    if (error instanceof multer.MulterError) {
      response.status(400).json({ error: "Could not process the cover image upload" });
      return;
    }
    response.status(400).json({
      error: error instanceof Error ? error.message : "Could not process the cover image upload",
    });
  });
};
