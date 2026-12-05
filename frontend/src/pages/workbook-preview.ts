export const ROWS_PER_PAGE = 40;
export const COLUMNS_PER_PAGE = 16;

export type WorkbookPreview = {
  sheets: string[];
  sheet: string;
  rows: string[][];
  columns: string[];
  firstRow: number;
  rowCount: number;
  colCount: number;
};
