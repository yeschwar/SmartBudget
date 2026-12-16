
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');

const router = express.Router();

// Temporary in-memory storage.
// Later this will be replaced by Supabase Storage + database records.
const receipts = new Map();

const MAX_FILE_SIZE = 10 * 1024 * 1024;

// Keep uploaded files in memory until storage integration is ready.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_FILE_SIZE,
        files: 1
    }
});

// Verify actual file signature, not only the extension or MIME type.
function validateImageSignature(buffer, mimetype) {
    if (!buffer || buffer.length < 8) {
        return false;
    }

    // JPEG signature: FF D8 FF
    if (
        mimetype === 'image/jpeg' &&
        buffer[0] === 0xFF &&
        buffer[1] === 0xD8 &&
        buffer[2] === 0xFF
    ) {
        return true;
    }

    // PNG signature
    const pngSignature = Buffer.from([
        0x89, 0x50, 0x4E, 0x47,
        0x0D, 0x0A, 0x1A, 0x0A
    ]);

    if (
        mimetype === 'image/png' &&
        buffer.subarray(0, 8).equals(pngSignature)
    ) {
        return true;
    }

    return false;
}

// Get receipts belonging to the current user.
router.get('/', (req, res) => {
    const userId = req.userId;

    if (!userId) {
        return res.status(401).json({
            ok: false,
            error: 'יש להתחבר למערכת כדי לצפות בקבלות'
        });
    }

    const userReceipts = Array.from(receipts.values())
        .filter(receipt => receipt.userId === userId)
        .map(receipt => ({
            id: receipt.id,
            filename: receipt.filename,
            size: receipt.size,
            uploadedAt: receipt.uploadedAt,
            extractionStatus: receipt.extractionStatus
        }));

    res.json({
        ok: true,
        receipts: userReceipts,
        storage: 'temporary-memory'
    });
});

// Upload a receipt image.
router.post(
    '/upload',
    (req, res, next) => {
        upload.single('receipt')(req, res, error => {
            if (!error) {
                return next();
            }

            if (error instanceof multer.MulterError) {
                if (error.code === 'LIMIT_FILE_SIZE') {
                    return res.status(413).json({
                        ok: false,
                        error: 'הקובץ גדול מדי. הגודל המרבי הוא 10MB'
                    });
                }

                return res.status(400).json({
                    ok: false,
                    error: 'שגיאה בהעלאת הקובץ'
                });
            }

            return res.status(400).json({
                ok: false,
                error: 'לא ניתן לקבל את הקובץ'
            });
        });
    },
    (req, res) => {
        const userId = req.userId;

        if (!userId) {
            return res.status(401).json({
                ok: false,
                error: 'יש להתחבר למערכת כדי להעלות קבלה'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                ok: false,
                error: 'לא נבחר קובץ להעלאה'
            });
        }

        const file = req.file;

        const allowedMimeTypes = [
            'image/jpeg',
            'image/png'
        ];

        if (!allowedMimeTypes.includes(file.mimetype)) {
            return res.status(415).json({
                ok: false,
                error: 'סוג הקובץ אינו נתמך. יש להעלות JPG או PNG'
            });
        }

        const extension = file.originalname
            .split('.')
            .pop()
            .toLowerCase();

        if (!['jpg', 'jpeg', 'png'].includes(extension)) {
            return res.status(415).json({
                ok: false,
                error: 'סיומת הקובץ אינה נתמכת'
            });
        }

        if (!validateImageSignature(file.buffer, file.mimetype)) {
            return res.status(400).json({
                ok: false,
                error: 'הקובץ אינו תמונת JPG או PNG תקינה'
            });
        }

        const receiptId = crypto.randomUUID();

        const receipt = {
            id: receiptId,
            userId: userId,
            filename: file.originalname,
            mimetype: file.mimetype,
            size: file.size,
            uploadedAt: new Date().toISOString(),

            // Actual uploaded image bytes, temporarily held in server memory.
            fileBuffer: file.buffer,

            // Extraction will be implemented later.
            extractionStatus: 'pending',
            extractedAmount: null,
            extractedDate: null,
            linkedExpenseId: null
        };

        receipts.set(receiptId, receipt);

        res.status(201).json({
            ok: true,
            message: 'הקבלה התקבלה בהצלחה',
            receipt: {
                id: receipt.id,
                filename: receipt.filename,
                size: receipt.size,
                uploadedAt: receipt.uploadedAt,
                extractionStatus: receipt.extractionStatus
            },
            storage: 'temporary-memory'
        });
    }
);

// Delete a receipt.
router.delete('/:id', (req, res) => {
    const userId = req.userId;
    const receiptId = req.params.id;

    if (!userId) {
        return res.status(401).json({
            ok: false,
            error: 'יש להתחבר למערכת כדי למחוק קבלה'
        });
    }

    const receipt = receipts.get(receiptId);

    if (!receipt || receipt.userId !== userId) {
        return res.status(404).json({
            ok: false,
            error: 'הקבלה לא נמצאה'
        });
    }

    receipts.delete(receiptId);

    res.json({
        ok: true,
        message: 'הקבלה נמחקה בהצלחה',
        id: receiptId
    });
});

module.exports = router;
