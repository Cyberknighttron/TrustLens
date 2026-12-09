import { ChangeEvent, DragEvent, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { createWorker } from 'tesseract.js';
import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { MAX_OCR_PAGES, MAX_PDF_PAGES, validateUploadedFile } from '../workspace/filePolicy';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface DocumentTextInputProps {
  purpose: 'claim' | 'privacy';
  onExtractedText: (text: string) => void;
}

function isSupportedFile(file: File): boolean {
  return /\.(pdf|jpe?g|png)$/i.test(file.name) ||
    ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type);
}

function canvasForPage(page: pdfjs.PDFPageProxy): { canvas: HTMLCanvasElement; viewport: pdfjs.PageViewport } {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(1.5, 1800 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  return { canvas, viewport };
}

async function extractPdf(file: File, setProgress: (message: string) => void): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    const document = await loadingTask.promise;
    if (document.numPages > MAX_PDF_PAGES) {
      throw new Error(`This PDF has ${document.numPages} pages. The limit is ${MAX_PDF_PAGES} pages.`);
    }

    const pages: Array<{ page: pdfjs.PDFPageProxy; text: string }> = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      setProgress(`Reading PDF page ${pageNumber} of ${document.numPages}…`);
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .filter(Boolean)
        .join(' ')
        .trim();
      pages.push({ page, text });
    }

    const needsOcr = pages.filter(({ text }) => text.length < 20);
    if (needsOcr.length > MAX_OCR_PAGES) {
      throw new Error(`This PDF needs OCR on more than ${MAX_OCR_PAGES} pages. Please select a smaller document or copy its text into the editor.`);
    }

    if (needsOcr.length > 0) {
      setProgress('Preparing local English OCR…');
      worker = await createWorker('eng', 1, {
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        logger: ({ progress, status }) => setProgress(`${status} ${Math.round(progress * 100)}%`),
      });
    }

    for (let index = 0; index < pages.length; index += 1) {
      if (pages[index].text.length >= 20 || !worker) continue;
      setProgress(`Recognising scanned page ${index + 1} of ${pages.length} locally…`);
      const { canvas: pageCanvas, viewport } = canvasForPage(pages[index].page);
      const context = pageCanvas.getContext('2d');
      if (!context) throw new Error('Could not prepare a page for local OCR.');
      await pages[index].page.render({ canvas: pageCanvas, canvasContext: context, viewport }).promise;
      pages[index].text = (await worker.recognize(pageCanvas)).data.text.trim();
      pageCanvas.width = 0;
      pageCanvas.height = 0;
    }

    return pages.map(({ text }, index) => `Page ${index + 1}\n${text}`).filter((part) => part.trim().length > 6).join('\n\n');
  } finally {
    try {
      await worker?.terminate();
    } finally {
      await loadingTask.destroy();
    }
  }
}

async function extractImage(file: File, setProgress: (message: string) => void): Promise<string> {
  setProgress('Preparing image for local OCR…');
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 30_000_000) {
    bitmap.close();
    throw new Error('This image is too large to process safely. Resize it or choose a smaller image.');
  }
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(bitmap.width * scale);
  canvas.height = Math.ceil(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('Could not prepare this image for local OCR.');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    worker = await createWorker('eng', 1, {
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      logger: ({ progress, status }) => setProgress(`${status} ${Math.round(progress * 100)}%`),
    });
    setProgress('Recognising image text locally…');
    return (await worker.recognize(canvas)).data.text.trim();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await worker?.terminate();
  }
}

export function DocumentTextInput({ purpose, onExtractedText }: DocumentTextInputProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const selectFile = (next: File | undefined) => {
    setError(null);
    setProgress('');
    if (!next) return;
    const fileError = validateUploadedFile(next);
    if (!isSupportedFile(next) || fileError) {
      setFile(null);
      setError(fileError ?? 'Choose a PDF, JPG, JPEG, or PNG file.');
      return;
    }
    setFile(next);
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => selectFile(event.target.files?.[0]);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    selectFile(event.dataTransfer.files[0]);
  };

  const extract = async () => {
    if (!file) return;
    setError(null);
    try {
      const text = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
        ? await extractPdf(file, setProgress)
        : await extractImage(file, setProgress);
      if (!text.trim()) throw new Error('No readable text was found. Try a clearer image or paste the text manually.');
      onExtractedText(text);
      setProgress('Text extracted. Review and edit it in the text field before analysis.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Text extraction failed. Try another file or paste the text manually.');
      setProgress('');
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-[#111A2E] p-4" aria-label="Document upload">
      <div
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-lg border border-dashed px-4 py-5 text-center ${dragging ? 'border-blue-400 bg-blue-500/10' : 'border-slate-700 bg-[#0B1120]'}`}
      >
        <FileUp className="mx-auto h-5 w-5 text-blue-300" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-slate-100">Drop a document or image here</p>
        <p className="mt-1 text-xs text-slate-400">PDF · JPG · PNG · up to 12 MB · PDFs up to 20 pages (scanned OCR up to 10 pages)</p>
        <input ref={fileInput} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={onFileChange} className="sr-only" />
        <button type="button" onClick={() => fileInput.current?.click()} className="mt-3 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
          Browse files
        </button>
        {file && <p className="mt-2 truncate text-xs text-slate-300">Selected: {file.name}</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={extract} disabled={!file || Boolean(progress && !progress.startsWith('Text extracted'))} className="rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50">
          Extract text locally
        </button>
        {progress && <p role="status" className="text-xs text-slate-400">{progress}</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        The file is processed in this browser and is not saved in localStorage. OCR downloads its engine assets from a third-party CDN and English recognition data from tessdata.projectnaptha.com; the document itself is not uploaded for OCR. {purpose === 'claim' ? 'Extracted text enters the session editor and is sent to the TrustLens backend only if you start claim verification.' : 'Extracted text stays in the session editor and privacy analysis remains local.'}
      </p>
    </section>
  );
}
