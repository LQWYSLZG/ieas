import * as XLSX from 'xlsx';
import { lotImportId, readLotWorkbook } from '../../pages/inventory-assistant/lots';
import { productionPlanId } from '../../pages/production-assistant/planning';
import { readProductionWorkbook } from '../../pages/production-assistant/workbook';
import type { DatasetInput } from '../workspace/store';

export function readPlanningFiles(files: { bytes: ArrayBuffer; file: File }[]): DatasetInput[] {
  if (!files.length || files.length > 2) throw Error('Select up to two files: one production workbook and one lot workbook or CSV.');
  const inputs: DatasetInput[] = [];
  for (const { bytes, file } of files) {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name) || !bytes.byteLength || bytes.byteLength > 8 * 1024 * 1024)
      throw Error(`${file.name}: select Excel or CSV within the supported size limits.`);
    const csv = /\.csv$/i.test(file.name);
    const book = XLSX.read(bytes, { type: 'array', bookSheets: true });
    const hasPlan = !csv && book.SheetNames.some(name => ['BOM', 'MPS', 'Co-Packer Slots'].includes(name));
    const hasLots = csv || book.SheetNames.includes('Lots');
    if (!hasPlan && !hasLots) throw Error(`${file.name}: no supported planning worksheets. Open HELP for the file requirements.`);
    try {
    if (hasPlan) inputs.push({ id: productionPlanId, kind: 'production', name: 'Production Plan',
      data: { ...readProductionWorkbook(bytes), sourceFiles: [file] } });
    if (hasLots) {
      if (bytes.byteLength > 5 * 1024 * 1024) throw Error(`${file.name}: lot workbooks support up to 5 MB.`);
      inputs.push({ id: lotImportId, kind: 'inventory-lots', name: 'Materials & Lots',
        data: { ...readLotWorkbook(bytes, file.name), sourceFiles: [file] } });
    }
    } catch (error) { throw Error(`${file.name}: ${error instanceof Error ? error.message : 'The file could not be read.'} Use the matching template in HELP.`); }
  }
  if (new Set(inputs.map(row => row.id)).size !== inputs.length) throw Error('Multiple files contain the same dataset type. Select one current production source and one current lot source.');
  return inputs;
}
