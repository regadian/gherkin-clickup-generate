import React, { useState } from 'react';
import { TestCase } from '../types';
import * as XLSX from 'xlsx';

interface ReviewTableProps {
  testCases: TestCase[];
  platform: string;
  packageName: string;
  featureMenu: string;
  clickUpTag: string;
  onUpdate: (index: number, updated: TestCase) => void;
  onSetTestCases?: (testCases: TestCase[]) => void;
  onAddTestCase?: () => void;
  onDeleteTestCase?: (index: number) => void;
}

/**
 * Helper to normalize literal '\n' string sequences into real linebreaks
 */
export function normalizeNewlines(val: string): string {
  if (!val) return '';
  return val.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
}

/**
 * Format string for TSV / Excel paste.
 */
function formatTSVField(val: string): string {
  if (!val) return '';
  const cleanVal = normalizeNewlines(val);
  if (cleanVal.includes('\n') || cleanVal.includes('\r') || cleanVal.includes('\t') || cleanVal.includes('"')) {
    return `"${cleanVal.replace(/"/g, '""')}"`;
  }
  return cleanVal;
}

/**
 * Parse TSV text copied from Excel or Google Sheets.
 */
function parseTSVFromExcel(tsvText: string): TestCase[] {
  if (!tsvText.trim()) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let insideQuotes = false;

  for (let i = 0; i < tsvText.length; i++) {
    const char = tsvText[i];
    const nextChar = tsvText[i + 1];

    if (insideQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i++;
      } else if (char === '"') {
        insideQuotes = false;
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        insideQuotes = true;
      } else if (char === '\t') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (char === '\n') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
  }

  if (currentCell || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  if (rows.length === 0) return [];

  let startIdx = 0;
  const firstRowLower = rows[0].map(c => c.toLowerCase());
  if (
    firstRowLower.some(
      c => c.includes('task name') || c.includes('title') || c.includes('description') || c.includes('priority')
    )
  ) {
    startIdx = 1;
  }

  const parsedCases: TestCase[] = [];
  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 0 || (row.length === 1 && !row[0])) continue;

    let title = row[0] || 'New Test Case';
    title = title.replace(/^(\[[^\]]+\]\s*)+/, '').trim() || title;

    const description = normalizeNewlines(row[1] || '');

    const priorityStr = (row[2] || 'Medium').toLowerCase();
    let priority: TestCase['priority'] = 'Medium';
    if (priorityStr.includes('urgent')) priority = 'Urgent';
    else if (priorityStr.includes('high')) priority = 'High';
    else if (priorityStr.includes('low')) priority = 'Low';
    else priority = 'Medium';

    parsedCases.push({
      title,
      description,
      priority,
    });
  }

  return parsedCases;
}

const ReviewTable: React.FC<ReviewTableProps> = ({
  testCases,
  platform,
  packageName,
  featureMenu,
  clickUpTag,
  onUpdate,
  onSetTestCases,
  onAddTestCase,
  onDeleteTestCase,
}) => {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [copiedRowIndex, setCopiedRowIndex] = useState<number | null>(null);

  const showNotification = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleExportExcel = () => {
    const data = testCases.map(tc => ({
      'Task Name': `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`,
      'Description': normalizeNewlines(tc.description),
      'Priority': tc.priority,
      'Tags': clickUpTag || 'N/A',
      'Package': packageName || 'N/A',
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Test Cases');

    worksheet['!cols'] = [
      { wch: 50 },
      { wch: 80 },
      { wch: 15 },
      { wch: 15 },
      { wch: 20 },
    ];

    XLSX.writeFile(workbook, `TestCases_${featureMenu || 'Review'}_${new Date().getTime()}.xlsx`);
    showNotification('Excel file downloaded.');
  };

  const handleAutoCleanLinebreaks = () => {
    if (onSetTestCases) {
      const cleaned = testCases.map(tc => ({
        ...tc,
        description: normalizeNewlines(tc.description),
      }));
      onSetTestCases(cleaned);
      showNotification('Linebreaks formatted into multi-line text.');
    }
  };

  const handleCopyTableTSV = async () => {
    const headers = ['Task Name', 'Description', 'Priority', 'Tags', 'Package'];
    const rows = testCases.map(tc => {
      const fullTaskName = `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`;
      return [
        formatTSVField(fullTaskName),
        formatTSVField(tc.description),
        formatTSVField(tc.priority),
        formatTSVField(clickUpTag || 'N/A'),
        formatTSVField(packageName || 'N/A'),
      ].join('\t');
    });

    const tsvContent = [headers.join('\t'), ...rows].join('\n');

    try {
      await navigator.clipboard.writeText(tsvContent);
      showNotification('Table copied to clipboard for Excel.');
    } catch {
      showNotification('Failed to copy. Please try again.');
    }
  };

  const handleCopyRowTSV = async (idx: number) => {
    const tc = testCases[idx];
    const fullTaskName = `[${platform || 'N/A'}][${packageName || 'N/A'}][${featureMenu || 'N/A'}] ${tc.title}`;
    const rowTSV = [
      formatTSVField(fullTaskName),
      formatTSVField(tc.description),
      formatTSVField(tc.priority),
      formatTSVField(clickUpTag || 'N/A'),
      formatTSVField(packageName || 'N/A'),
    ].join('\t');

    try {
      await navigator.clipboard.writeText(rowTSV);
      setCopiedRowIndex(idx);
      setTimeout(() => setCopiedRowIndex(null), 2000);
      showNotification(`Row #${idx + 1} copied for Excel.`);
    } catch {
      showNotification('Failed to copy row.');
    }
  };

  const handleEdit = (index: number, field: keyof TestCase, value: string) => {
    const cleanValue = field === 'description' ? normalizeNewlines(value) : value;
    const updated = { ...testCases[index], [field]: cleanValue };
    onUpdate(index, updated);
  };

  const handleProcessPastedData = (mode: 'replace' | 'append') => {
    const parsed = parseTSVFromExcel(pastedText);
    if (parsed.length === 0) {
      showNotification('No valid test cases found in pasted data.');
      return;
    }

    if (mode === 'replace' && onSetTestCases) {
      onSetTestCases(parsed);
      showNotification(`Replaced with ${parsed.length} test cases from Excel.`);
    } else if (mode === 'append' && onSetTestCases) {
      onSetTestCases([...testCases, ...parsed]);
      showNotification(`Added ${parsed.length} test cases from Excel.`);
    }

    setPastedText('');
    setShowPasteModal(false);
  };

  return (
    <div className="space-y-4">
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 text-xs font-medium">
          <svg className="w-4 h-4 text-teal-400 dark:text-teal-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {testCases.length} rows
          </span>
          {onAddTestCase && (
            <button
              type="button"
              onClick={onAddTestCase}
              className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Add Row
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoCleanLinebreaks}
            className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Convert literal \n into multi-line text"
          >
            Format Linebreaks
          </button>

          <button
            type="button"
            onClick={handleCopyTableTSV}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Copy Table
          </button>

          <button
            type="button"
            onClick={() => setShowPasteModal(true)}
            className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Paste from Excel
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Export XLSX
          </button>
        </div>
      </div>

      {/* Main Table */}
      {testCases.length === 0 ? (
        <div className="p-10 text-center text-zinc-500 dark:text-zinc-400 border border-dashed border-zinc-300 dark:border-zinc-800 rounded-xl bg-zinc-50/50 dark:bg-zinc-950/50 space-y-3">
          <p className="text-sm">No test cases match the current table view.</p>
          <button
            type="button"
            onClick={() => setShowPasteModal(true)}
            className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-medium cursor-pointer"
          >
            Paste Rows from Excel
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950">
          <table className="w-full text-left border-collapse min-w-[960px]">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 text-xs font-semibold border-b border-zinc-200 dark:border-zinc-800 select-none">
                <th className="px-3 py-3 w-12 text-center">#</th>
                <th className="px-4 py-3 w-1/4">Task Name</th>
                <th className="px-4 py-3 w-2/5">Description</th>
                <th className="px-4 py-3 w-32">Priority</th>
                <th className="px-4 py-3 w-28">Tag</th>
                <th className="px-4 py-3 w-28">Package</th>
                <th className="px-3 py-3 w-24 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="text-sm divide-y divide-zinc-100 dark:divide-zinc-800">
              {testCases.map((tc, idx) => (
                <tr key={idx} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-900/60 transition-colors">
                  <td className="px-3 py-3.5 align-top text-center text-xs text-zinc-400 font-mono tabular-nums">
                    {idx + 1}
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    <input
                      className="bg-transparent border border-transparent focus:border-teal-600 focus:bg-white dark:focus:bg-zinc-900 w-full text-zinc-900 dark:text-zinc-100 outline-none p-1.5 rounded transition-colors font-medium text-sm"
                      value={tc.title}
                      onChange={(e) => handleEdit(idx, 'title', e.target.value)}
                      placeholder="Task Title"
                    />
                    <div className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1 font-mono truncate max-w-[260px]">
                      [{platform || 'N/A'}][{packageName || 'N/A'}][{featureMenu || 'N/A'}]
                    </div>
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    <textarea
                      className="bg-transparent border border-transparent focus:border-teal-600 focus:bg-white dark:focus:bg-zinc-900 w-full text-zinc-700 dark:text-zinc-300 outline-none p-1.5 rounded text-xs min-h-[88px] font-mono resize-y leading-relaxed transition-colors"
                      value={normalizeNewlines(tc.description)}
                      onChange={(e) => handleEdit(idx, 'description', e.target.value)}
                      placeholder="Gherkin scenario steps..."
                    />
                  </td>

                  <td className="px-4 py-3.5 align-top">
                    <select
                      className="bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 rounded-md px-2.5 py-1 text-xs text-zinc-800 dark:text-zinc-200 outline-none focus:border-teal-600 font-medium"
                      value={tc.priority}
                      onChange={(e) => handleEdit(idx, 'priority', e.target.value as any)}
                    >
                      <option value="Urgent">Urgent</option>
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </td>

                  <td className="px-4 py-3.5 align-top text-xs font-mono text-zinc-600 dark:text-zinc-400">
                    {clickUpTag || '—'}
                  </td>

                  <td className="px-4 py-3.5 align-top text-xs font-mono text-zinc-600 dark:text-zinc-400">
                    {packageName || '—'}
                  </td>

                  <td className="px-3 py-3.5 align-top text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyRowTSV(idx)}
                        className={`p-1.5 rounded text-xs transition-colors cursor-pointer ${
                          copiedRowIndex === idx
                            ? 'bg-teal-700 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                        }`}
                        title="Copy this row for Excel"
                      >
                        {copiedRowIndex === idx ? (
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                          </svg>
                        )}
                      </button>

                      {onDeleteTestCase && (
                        <button
                          type="button"
                          onClick={() => onDeleteTestCase(idx)}
                          className="p-1.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 rounded text-xs transition-colors cursor-pointer"
                          title="Delete test case"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Paste Modal */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Paste Table Data from Excel
              </h3>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white text-xl leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Copy rows from Excel or Google Sheets (columns: Task Name, Description, Priority) and paste them below:
            </p>

            <textarea
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={`Task Name\tDescription\tPriority\nLogin Valid\tGiven user on login page...\tHigh`}
              rows={8}
              className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 text-xs text-zinc-800 dark:text-zinc-200 font-mono outline-none focus:border-teal-600"
            />

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-lg text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleProcessPastedData('append')}
                disabled={!pastedText.trim()}
                className="px-4 py-2 bg-zinc-900 dark:bg-zinc-700 hover:bg-zinc-800 text-white rounded-lg text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                Append Rows
              </button>
              <button
                type="button"
                onClick={() => handleProcessPastedData('replace')}
                disabled={!pastedText.trim()}
                className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                Replace Table
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReviewTable;
