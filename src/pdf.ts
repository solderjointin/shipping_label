import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { waitForImages } from './label-view';

export async function createLabelPdf(element: HTMLElement): Promise<jsPDF> {
  if (document.fonts) {
    await document.fonts.ready;
  }
  await waitForImages(element);

  const canvas = await html2canvas(element, {
    scale: 4,
    backgroundColor: '#ffffff',
    logging: false,
    useCORS: true,
    width: element.offsetWidth,
    height: element.offsetHeight,
  });

  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error('The label preview could not be rendered.');
  }

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [210, 148],
    compress: true,
  });

  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 148, undefined, 'FAST');
  return pdf;
}

export async function exportPdfFromElement(element: HTMLElement, filename: string): Promise<void> {
  const pdf = await createLabelPdf(element);
  pdf.save(filename);
}
