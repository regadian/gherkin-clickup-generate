import React, { useState } from 'react';
import { TestCase, ClickUpResult, SyncResult } from '../types';
import { CheckIcon } from './icons/CheckIcon';
import { XCircleIcon } from './icons/XCircleIcon';
import Input from './Input';
import TextArea from './TextArea';
import Select from './Select';
import { PencilIcon } from './icons/PencilIcon';
import { CheckIconSmall } from './icons/CheckIconSmall';
import GherkinViewer from './GherkinViewer';
import { Trash2 } from 'lucide-react';

interface TestCaseCardProps {
  testCase: TestCase;
  result?: ClickUpResult | SyncResult;
  index: number;
  onUpdate: (index: number, updatedTestCase: TestCase) => void;
  onDelete?: (index: number) => void;
}

const TestCaseCard: React.FC<TestCaseCardProps> = ({ testCase, result, index, onUpdate, onDelete }) => {
  const [isEditing, setIsEditing] = useState(false);

  const getStatusIndicator = () => {
    if (!result) return null;

    const taskId = ('clickUpId' in result ? result.clickUpId : result.id) || 'Created';

    if (result.success) {
      return (
        <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-xs font-medium">
          <CheckIcon className="w-4 h-4 shrink-0" />
          <span className="truncate">Synced (ID: {taskId})</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-1.5 text-red-700 dark:text-red-400 text-xs font-medium">
        <XCircleIcon className="w-4 h-4 shrink-0" />
        <span className="truncate" title={result.message}>Error: {result.message}</span>
      </div>
    );
  };

  return (
    <article
      className={`bg-white dark:bg-zinc-900 p-5 rounded-xl border ${
        result
          ? result.success
            ? 'border-emerald-300 dark:border-emerald-700'
            : 'border-red-300 dark:border-red-700'
          : 'border-zinc-200 dark:border-zinc-800'
      } transition-colors duration-150`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-baseline gap-2.5 flex-1 min-w-0">
          <span className="text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
            {String(index + 1).padStart(2, '0')}
          </span>
          <Input
            value={testCase.title}
            onChange={(e) => onUpdate(index, { ...testCase, title: e.target.value })}
            className="!font-semibold !text-base text-zinc-900 dark:text-zinc-100 !bg-transparent !border-0 !px-0 !py-0 focus:!ring-0 flex-1 min-w-0"
            aria-label="Test Case Title"
          />
        </div>
        <Select
          className="shrink-0 !w-auto !py-1 !px-2.5 !text-xs font-medium"
          value={testCase.priority}
          onChange={(e) => onUpdate(index, { ...testCase, priority: e.target.value as TestCase['priority'] })}
          aria-label="Test Case Priority"
        >
          <option value="Urgent">Urgent</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </Select>
      </div>

      {isEditing ? (
        <TextArea
          className="mt-3 !bg-zinc-50 dark:!bg-zinc-950 p-3.5 text-xs whitespace-pre-wrap font-mono w-full"
          value={testCase.description}
          onChange={(e) => onUpdate(index, { ...testCase, description: e.target.value })}
          rows={9}
          aria-label="Test Case Description"
          autoFocus
        />
      ) : (
        <GherkinViewer gherkinText={testCase.description} />
      )}

      <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex justify-between items-center gap-3">
        <div className="flex-1 min-w-0">
          {getStatusIndicator()}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(index)}
              className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              aria-label="Delete test case"
              title="Delete test case"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsEditing(!isEditing)}
            className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white px-3 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={isEditing ? 'Save changes' : 'Edit test case'}
          >
            {isEditing ? (
              <>
                <CheckIconSmall className="w-3.5 h-3.5" />
                Done
              </>
            ) : (
              <>
                <PencilIcon className="w-3.5 h-3.5" />
                Edit
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};

export default TestCaseCard;
