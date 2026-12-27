
window.Views = window.Views || {};

window.Views.renderReceipts = function () {
    const container = document.getElementById('app-content');

    // Keep actual user-selected files in frontend memory for this session.
    // Persistent storage and DB integration will be implemented later.
    window.receiptsGallery = window.receiptsGallery || [];

    let selectedFile = null;
    let selectedPreviewUrl = null;

    container.innerHTML = `
        <div class="space-y-6">

            <!-- Page header -->
            <div>
                <h2 class="text-2xl font-bold text-slate-800">
                    קבלות והוצאות
                </h2>
                <p class="text-slate-500 mt-1">
                    העלאת קבלות, צילום וניהול מסמכים
                </p>
            </div>

            <!-- Upload section -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <h3 class="text-lg font-bold text-slate-800 mb-2">
                    העלאת קבלה
                </h3>

                <p class="text-sm text-slate-500 mb-5">
                    ניתן לבחור תמונת קבלה מהמחשב או לצלם קבלה חדשה.
                    קבצים נתמכים: JPG ו-PNG. גודל מרבי: 10MB.
                </p>

                <div class="flex flex-wrap gap-3 mb-5">
                    <button
                        id="chooseReceiptBtn"
                        class="bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl font-medium">
                        בחירת תמונה מהמחשב
                    </button>

                    <button
                        id="captureReceiptBtn"
                        class="bg-slate-100 hover:bg-slate-200 text-slate-800 px-5 py-3 rounded-xl font-medium">
                        צילום קבלה
                    </button>
                </div>

                <input
                    type="file"
                    id="receiptFileInput"
                    accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                    class="hidden">

                <input
                    type="file"
                    id="receiptCameraInput"
                    accept="image/*"
                    capture="environment"
                    class="hidden">

                <div id="receiptMessage" class="text-sm mb-4"></div>

                <!-- Preview -->
                <div id="receiptPreviewContainer" class="hidden">
                    <div class="border border-slate-200 rounded-xl p-4 bg-slate-50">
                        <h4 class="font-semibold text-slate-700 mb-3">
                            תצוגה מקדימה
                        </h4>

                        <img
                            id="receiptPreview"
                            class="max-h-96 max-w-full mx-auto rounded-lg object-contain"
                            alt="תצוגה מקדימה של הקבלה">

                        <div id="receiptBlurWarning"
                            class="hidden mt-4 bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-lg text-sm">
                            ייתכן שהתמונה מטושטשת. מומלץ לצלם או לבחור תמונה ברורה יותר.
                        </div>

                        <div class="flex flex-wrap gap-3 mt-4">
                            <button
                                id="addReceiptBtn"
                                class="bg-green-600 hover:bg-green-700 text-white px-5 py-3 rounded-xl font-medium">
                                הוסף לגלריה
                            </button>

                            <button
                                id="retakeReceiptBtn"
                                class="bg-slate-200 hover:bg-slate-300 text-slate-800 px-5 py-3 rounded-xl font-medium">
                                צלם / בחר מחדש
                            </button>
                        </div>
                    </div>
                </div>

                <p class="text-xs text-slate-400 mt-4">
                    בשלב זה הקבלה נשמרת בזיכרון הממשק בלבד.
                    שמירה בשרת וחילוץ נתונים יחוברו בהמשך.
                </p>
            </div>

            <!-- Gallery section -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                <div class="flex flex-wrap justify-between items-center gap-3 mb-5">
                    <div>
                        <h3 class="text-lg font-bold text-slate-800">
                            גלריית קבלות
                        </h3>
                        <p class="text-sm text-slate-500 mt-1">
                            הקבלות שבחרת במהלך השימוש הנוכחי
                        </p>
                    </div>

                    <span id="receiptGalleryCount"
                        class="bg-slate-100 text-slate-600 px-3 py-1 rounded-full text-sm">
                        0 קבלות
                    </span>
                </div>

                <div id="receiptGallery" class="space-y-4">
                    <div class="text-center py-10 text-slate-400">
                        <p class="text-lg">אין עדיין קבלות בגלריה</p>
                        <p class="text-sm mt-2">
                            בחר תמונה או צלם קבלה כדי להתחיל
                        </p>
                    </div>
                </div>
            </div>

        </div>
        <!-- Live camera -->
<div id="receiptCameraPanel"
    class="hidden bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">

    <h3 class="text-lg font-bold text-slate-800 mb-4">
        צילום קבלה באמצעות מצלמה
    </h3>

    <video
        id="receiptCameraVideo"
        autoplay
        playsinline
        class="w-full max-h-96 bg-black rounded-xl object-contain">
    </video>

    <canvas id="receiptCameraCanvas" class="hidden"></canvas>

    <div class="flex gap-3 mt-4">
        <button id="takeReceiptPhoto"
            class="bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl">
            צלם תמונה
        </button>

        <button id="closeReceiptCamera"
            class="bg-slate-200 hover:bg-slate-300 text-slate-800 px-5 py-3 rounded-xl">
            סגור מצלמה
        </button>
    </div>
</div>

        <!-- Receipt viewer -->
        <div id="receiptViewer"
            class="hidden fixed inset-0 z-50 bg-black bg-opacity-70 flex items-center justify-center p-4">

            <div class="bg-white rounded-2xl p-5 max-w-3xl w-full max-h-full overflow-auto">
                <div class="flex justify-between items-center mb-4">
                    <h3 class="font-bold text-lg">צפייה בקבלה</h3>

                    <button
                        id="closeReceiptViewer"
                        class="text-slate-500 hover:text-slate-800 text-2xl">
                        ×
                    </button>
                </div>

                <img
                    id="receiptViewerImage"
                    class="max-w-full max-h-[70vh] mx-auto object-contain rounded-lg"
                    alt="קבלה">

                <div id="receiptViewerInfo" class="text-sm text-slate-500 mt-4"></div>
            </div>
        </div>
    `;

    const fileInput = document.getElementById('receiptFileInput');
    const cameraInput = document.getElementById('receiptCameraInput');
    const previewContainer = document.getElementById('receiptPreviewContainer');
    const previewImage = document.getElementById('receiptPreview');
    const message = document.getElementById('receiptMessage');
    const blurWarning = document.getElementById('receiptBlurWarning');
    const gallery = document.getElementById('receiptGallery');
    const galleryCount = document.getElementById('receiptGalleryCount');
    const addButton = document.getElementById('addReceiptBtn');

    function showMessage(text, type = 'info') {
        const colors = {
            info: 'text-blue-600',
            success: 'text-green-600',
            error: 'text-red-600',
            warning: 'text-amber-600'
        };

        message.className = `text-sm mb-4 ${colors[type] || colors.info}`;
        message.textContent = text;
    }

    function clearSelectedFile() {
        selectedFile = null;

        if (selectedPreviewUrl) {
            URL.revokeObjectURL(selectedPreviewUrl);
            selectedPreviewUrl = null;
        }

        previewContainer.classList.add('hidden');
        blurWarning.classList.add('hidden');
    }

    function isValidReceiptFile(file) {
        const allowedTypes = ['image/jpeg', 'image/png'];
        const maxSize = 10 * 1024 * 1024;

        if (!allowedTypes.includes(file.type)) {
            showMessage('סוג קובץ לא נתמך. יש לבחור תמונת JPG או PNG.', 'error');
            return false;
        }

        if (file.size > maxSize) {
            showMessage('הקובץ גדול מדי. הגודל המרבי המותר הוא 10MB.', 'error');
            return false;
        }

        if (file.size === 0) {
            showMessage('הקובץ ריק ולא ניתן להשתמש בו.', 'error');
            return false;
        }

        return true;
    }

    // Preliminary browser-side blur estimate.
    // This is a simple heuristic, not reliable professional image validation.
    function estimateBlur(imageElement) {
        try {
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d', { willReadFrequently: true });

            const width = 120;
            const height = Math.max(
                1,
                Math.round(imageElement.naturalHeight * width / imageElement.naturalWidth)
            );

            canvas.width = width;
            canvas.height = height;

            context.drawImage(imageElement, 0, 0, width, height);

            const pixels = context.getImageData(0, 0, width, height).data;
            const gray = new Float32Array(width * height);

            for (let i = 0; i < width * height; i++) {
                const pixelIndex = i * 4;

                gray[i] =
                    0.299 * pixels[pixelIndex] +
                    0.587 * pixels[pixelIndex + 1] +
                    0.114 * pixels[pixelIndex + 2];
            }

            let edgeSum = 0;
            let count = 0;

            for (let y = 1; y < height - 1; y++) {
                for (let x = 1; x < width - 1; x++) {
                    const index = y * width + x;

                    const laplacian =
                        gray[index - width] +
                        gray[index + width] +
                        gray[index - 1] +
                        gray[index + 1] -
                        4 * gray[index];

                    edgeSum += Math.abs(laplacian);
                    count++;
                }
            }

            const averageEdgeStrength = count ? edgeSum / count : 0;

            // A low edge strength can indicate blur, but can also occur
            // in a naturally plain or low-contrast image.
            return averageEdgeStrength < 8;
        } catch (error) {
            return false;
        }
    }

    function handleFileSelection(file) {
        clearSelectedFile();

        if (!file) {
            return;
        }

        if (!isValidReceiptFile(file)) {
            return;
        }

        selectedFile = file;
        selectedPreviewUrl = URL.createObjectURL(file);

        previewImage.onload = function () {
            previewContainer.classList.remove('hidden');

            if (estimateBlur(previewImage)) {
                blurWarning.classList.remove('hidden');
            } else {
                blurWarning.classList.add('hidden');
            }
        };

        previewImage.src = selectedPreviewUrl;

        showMessage('התמונה נבחרה בהצלחה. ניתן לבדוק אותה לפני הוספה לגלריה.', 'success');
    }

    document.getElementById('chooseReceiptBtn').addEventListener('click', function () {
        fileInput.click();
    });

let cameraStream = null;

async function startReceiptCamera() {
    const panel = document.getElementById('receiptCameraPanel');
    const video = document.getElementById('receiptCameraVideo');

    try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: 'environment'
            },
            audio: false
        });

        video.srcObject = cameraStream;
        panel.classList.remove('hidden');

        showMessage('המצלמה הופעלה. כוון אותה לקבלה ולחץ על צילום תמונה.', 'info');
    } catch (error) {
        showMessage('לא ניתן לפתוח את המצלמה. בדוק את הרשאות הדפדפן.', 'error');
    }
}

function stopReceiptCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }

    document.getElementById('receiptCameraVideo').srcObject = null;
    document.getElementById('receiptCameraPanel').classList.add('hidden');
}

document.getElementById('captureReceiptBtn').addEventListener('click', startReceiptCamera);

document.getElementById('retakeReceiptBtn').addEventListener('click', startReceiptCamera);

document.getElementById('closeReceiptCamera').addEventListener('click', stopReceiptCamera);

document.getElementById('takeReceiptPhoto').addEventListener('click', function () {
    const video = document.getElementById('receiptCameraVideo');
    const canvas = document.getElementById('receiptCameraCanvas');

    if (!video.videoWidth || !video.videoHeight) {
        showMessage('המצלמה עדיין לא מוכנה. נסה שוב בעוד רגע.', 'error');
        return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(function (blob) {
        if (!blob) {
            showMessage('לא הצלחנו לצלם את התמונה.', 'error');
            return;
        }

        const file = new File([blob], 'receipt-camera.jpg', {
            type: 'image/jpeg'
        });

        stopReceiptCamera();
        handleFileSelection(file);
    }, 'image/jpeg', 0.92);
});
    fileInput.addEventListener('change', function () {
        handleFileSelection(fileInput.files[0]);
        fileInput.value = '';
    });

    cameraInput.addEventListener('change', function () {
        handleFileSelection(cameraInput.files[0]);
        cameraInput.value = '';
    });

    addButton.addEventListener('click', function () {
        if (!selectedFile) {
            showMessage('יש לבחור תמונה לפני הוספת קבלה.', 'error');
            return;
        }

        const receipt = {
            id: Date.now() + Math.random(),
            file: selectedFile,
            imageUrl: selectedPreviewUrl,
            filename: selectedFile.name,
            size: selectedFile.size,
            addedAt: new Date(),
            date: null,
            amount: null,
            linkedExpense: null
        };

        window.receiptsGallery.push(receipt);

        // Transfer ownership of the preview URL to the gallery.
        selectedPreviewUrl = null;
        selectedFile = null;

        previewContainer.classList.add('hidden');

        showMessage('הקבלה נוספה לגלריה בממשק.', 'success');

        renderGallery();
    });

    function renderGallery() {
        const receipts = window.receiptsGallery;

        galleryCount.textContent = `${receipts.length} קבלות`;

        if (receipts.length === 0) {
            gallery.innerHTML = `
                <div class="text-center py-10 text-slate-400">
                    <p class="text-lg">אין עדיין קבלות בגלריה</p>
                    <p class="text-sm mt-2">
                        בחר תמונה או צלם קבלה כדי להתחיל
                    </p>
                </div>
            `;
            return;
        }

        gallery.innerHTML = '';

        receipts.forEach(function (receipt) {
            const card = document.createElement('div');

            card.className =
                'border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-4';

            card.innerHTML = `
                <img
                    src="${receipt.imageUrl}"
                    alt="תצוגה מקדימה של קבלה"
                    class="w-full md:w-32 h-32 object-contain bg-slate-50 rounded-lg">

                <div class="flex-1">
                    <h4 class="font-semibold text-slate-800 break-all">
                        ${escapeReceiptText(receipt.filename)}
                    </h4>

                    <p class="text-sm text-slate-500 mt-2">
                        תאריך: טרם חולץ
                    </p>

                    <p class="text-sm text-slate-500 mt-1">
                        סכום: טרם חולץ
                    </p>

                    <p class="text-sm text-slate-500 mt-1">
                        ${receipt.linkedExpense
                            ? `הוצאה מקושרת: ₪${Number(receipt.linkedExpense.amount).toLocaleString('he-IL')} (${escapeReceiptText(receipt.linkedExpense.date)})`
                            : 'הוצאה מקושרת: טרם קושרה'}
                    </p>

                    <p class="text-xs text-slate-400 mt-2">
                        ${(receipt.size / 1024).toFixed(1)} KB
                    </p>

                    <div class="flex flex-wrap gap-2 mt-4">
                        <button
                            data-view-receipt="${receipt.id}"
                            class="bg-blue-50 hover:bg-blue-100 text-blue-700 px-4 py-2 rounded-lg text-sm">
                            צפייה בקבלה
                        </button>

                        ${receipt.linkedExpense ? '' : `
                        <button
                            data-expense-receipt="${receipt.id}"
                            class="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-4 py-2 rounded-lg text-sm">
                            יצירת הוצאה מהקבלה
                        </button>`}

                        <button
                            data-delete-receipt="${receipt.id}"
                            class="bg-red-50 hover:bg-red-100 text-red-700 px-4 py-2 rounded-lg text-sm">
                            מחיקת קבלה
                        </button>
                    </div>

                    <div data-expense-form-for="${receipt.id}" class="hidden mt-4"></div>
                </div>
            `;

            gallery.appendChild(card);
        });

        gallery.querySelectorAll('[data-expense-receipt]').forEach(function (button) {
            button.addEventListener('click', function () {
                const id = Number(button.dataset.expenseReceipt);
                const receipt = receipts.find(item => item.id === id);
                const holder = gallery.querySelector('[data-expense-form-for="' + button.dataset.expenseReceipt + '"]');

                if (!receipt || !holder) return;

                openExpenseForm(receipt, holder);
            });
        });

        gallery.querySelectorAll('[data-view-receipt]').forEach(function (button) {
            button.addEventListener('click', function () {
                const id = Number(button.dataset.viewReceipt);
                const receipt = receipts.find(item => item.id === id);

                if (!receipt) return;

                document.getElementById('receiptViewerImage').src = receipt.imageUrl;

                document.getElementById('receiptViewerInfo').textContent =
                    `${receipt.filename} — תאריך וסכום יתווספו לאחר חיבור חילוץ הנתונים.`;

                document.getElementById('receiptViewer').classList.remove('hidden');
            });
        });

        gallery.querySelectorAll('[data-delete-receipt]').forEach(function (button) {
            button.addEventListener('click', function () {
                const id = Number(button.dataset.deleteReceipt);
                const receipt = receipts.find(item => item.id === id);

                if (!receipt) return;

                const confirmed = confirm('האם למחוק את הקבלה מהגלריה?');

                if (!confirmed) return;

                URL.revokeObjectURL(receipt.imageUrl);

                window.receiptsGallery =
                    window.receiptsGallery.filter(item => item.id !== id);

                renderGallery();
            });
        });
    }

    // US 480: confirm the receipt details and create an expense linked to it.
    // The expense is saved through the regular transactions API, so it counts in the budget immediately.
    async function openExpenseForm(receipt, holder) {
        holder.classList.remove('hidden');
        holder.innerHTML = '<p class="text-sm text-slate-500">טוען קטגוריות...</p>';

        let categories = [];
        try {
            const data = await apiFetch('/transactions/categories');
            categories = data.categories || [];
        } catch (err) {
            holder.innerHTML = '<p class="text-sm text-red-600">טעינת הקטגוריות נכשלה</p>';
            return;
        }

        const today = new Date().toISOString().slice(0, 10);
        const options = categories
            .map(function (cat) {
                return '<option value="' + escapeReceiptText(cat.id) + '">' + escapeReceiptText(cat.name) + '</option>';
            })
            .join('');

        holder.innerHTML = `
            <form class="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3" novalidate>
                <p class="text-sm font-semibold text-slate-700">אישור פרטי הקבלה ויצירת הוצאה</p>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <input type="number" min="0" step="0.01" data-field="amount" placeholder="סכום (₪)"
                        class="border border-slate-300 rounded-lg px-3 py-2 text-sm">
                    <input type="date" data-field="date" value="${today}"
                        class="border border-slate-300 rounded-lg px-3 py-2 text-sm">
                    <select data-field="category" class="border border-slate-300 rounded-lg px-3 py-2 text-sm">
                        <option value="">בחירת קטגוריה</option>${options}
                    </select>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input type="text" data-field="merchant" maxlength="100" placeholder="שם בית העסק (להצעת קטגוריה)"
                        class="border border-slate-300 rounded-lg px-3 py-2 text-sm">
                    <input type="text" data-field="items" maxlength="200" placeholder="פריטים בקבלה, מופרדים בפסיק (לא חובה)"
                        class="border border-slate-300 rounded-lg px-3 py-2 text-sm">
                </div>
                <div data-field="suggestion" class="hidden flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-sm text-slate-700"></div>
                <input type="text" data-field="note" maxlength="250" placeholder="הערה (לא חובה)"
                    class="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm">
                <p data-field="error" class="hidden text-sm text-red-600"></p>
                <div class="flex gap-2 items-center">
                    <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-sm font-medium">שמירת הוצאה</button>
                    <button type="button" data-field="cancel" class="bg-white border border-slate-300 text-slate-700 px-4 py-2 rounded-lg text-sm">ביטול</button>
                    <button type="button" data-field="reset-learning" class="mr-auto text-xs text-slate-500 hover:text-rose-600 underline">איפוס למידת הקטגוריות</button>
                </div>
            </form>
        `;

        const form = holder.querySelector('form');
        const field = function (name) {
            return form.querySelector('[data-field="' + name + '"]');
        };

        function showFormError(text) {
            field('error').textContent = text;
            field('error').classList.remove('hidden');
        }

        // Feature 4.3 (US 470, 475): suggest one category from the merchant name and the items.
        // The suggestion only fills the form after the user approves it; nothing is saved before "שמירת הוצאה".
        let suggestionTimer = null;

        function renderSuggestion(suggestion) {
            const box = field('suggestion');
            box.innerHTML = '';
            if (suggestion && suggestion.category_id) {
                const label = document.createElement('span');
                label.append('הקטגוריה המוצעת: ');
                const name = document.createElement('strong');
                name.textContent = suggestion.category_name;
                label.appendChild(name);
                if (suggestion.source === 'learned') label.append(' (לפי התיקון הקודם שלך)');
                const approve = document.createElement('button');
                approve.type = 'button';
                approve.textContent = 'אישור ההצעה';
                approve.className = 'bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 rounded-lg text-xs font-medium';
                approve.addEventListener('click', function () {
                    field('category').value = suggestion.category_id;
                    box.classList.add('hidden');
                });
                box.append(label, approve);
            } else {
                box.textContent = 'ללא קטגוריה - לא נמצאה הצעה מתאימה, ניתן לבחור קטגוריה ידנית';
            }
            box.classList.remove('hidden');
        }

        async function requestSuggestion() {
            const merchant = field('merchant').value.trim();
            const items = field('items').value.trim();
            if (!merchant && !items) {
                field('suggestion').classList.add('hidden');
                return;
            }
            try {
                const res = await apiFetch('/categorization/suggest', {
                    method: 'POST',
                    body: JSON.stringify({ merchant: merchant, items: items })
                });
                renderSuggestion(res.suggestion);
            } catch (err) {
                field('suggestion').classList.add('hidden');
            }
        }

        function scheduleSuggestion() {
            clearTimeout(suggestionTimer);
            suggestionTimer = setTimeout(requestSuggestion, 400);
        }

        field('merchant').addEventListener('input', scheduleSuggestion);
        field('items').addEventListener('input', scheduleSuggestion);

        // US 485: reset everything the system learned from the user's corrections.
        field('reset-learning').addEventListener('click', async function () {
            if (!confirm('לאפס את כל תיקוני הקטגוריות שהמערכת למדה?')) return;
            try {
                await apiFetch('/categorization/rules', { method: 'DELETE' });
                showMessage('למידת הקטגוריות אופסה.', 'success');
                requestSuggestion();
            } catch (err) {
                showFormError(err.message || 'איפוס הלמידה נכשל');
            }
        });

        field('cancel').addEventListener('click', function () {
            holder.classList.add('hidden');
            holder.innerHTML = '';
        });

        form.addEventListener('submit', async function (event) {
            event.preventDefault();
            field('error').classList.add('hidden');

            const amount = Number(field('amount').value);
            const date = field('date').value;
            const categoryId = field('category').value;

            if (!(amount > 0)) return showFormError('יש להזין סכום חיובי');
            if (!date) return showFormError('יש לבחור תאריך');
            if (!categoryId) return showFormError('יש לבחור קטגוריה');

            const submitButton = form.querySelector('button[type="submit"]');
            submitButton.disabled = true;

            try {
                const res = await apiFetch('/transactions', {
                    method: 'POST',
                    body: JSON.stringify({
                        type: 'expense',
                        amount: amount,
                        transaction_date: date,
                        category_id: categoryId,
                        note: field('note').value,
                        receipt_id: String(receipt.id),
                        receipt_name: receipt.filename
                    })
                });

                receipt.linkedExpense = {
                    id: res.transaction.id,
                    amount: res.transaction.amount,
                    date: res.transaction.transaction_date
                };

                // US 485: remember the category chosen for this merchant (best effort, never blocks the expense).
                const merchant = field('merchant').value.trim();
                if (merchant) {
                    try {
                        await apiFetch('/categorization/learn', {
                            method: 'POST',
                            body: JSON.stringify({ merchant: merchant, category_id: categoryId })
                        });
                    } catch (learnErr) {
                        // the expense is already saved; learning is optional
                    }
                }
                showMessage('ההוצאה נוצרה מהקבלה ונכללה בתקציב.', 'success');
                renderGallery();
            } catch (err) {
                submitButton.disabled = false;
                showFormError(err.message || 'יצירת ההוצאה נכשלה');
            }
        });
    }

    function escapeReceiptText(value) {
        return String(value)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
    }

    document.getElementById('closeReceiptViewer').addEventListener('click', function () {
        document.getElementById('receiptViewer').classList.add('hidden');
    });

    document.getElementById('receiptViewer').addEventListener('click', function (event) {
        if (event.target.id === 'receiptViewer') {
            document.getElementById('receiptViewer').classList.add('hidden');
        }
    });

    renderGallery();
};
