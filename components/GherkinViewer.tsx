import React from 'react';

interface GherkinViewerProps {
  gherkinText: string;
}

const GherkinViewer: React.FC<GherkinViewerProps> = ({ gherkinText }) => {
  if (!gherkinText) {
    return (
      <div className="mt-3 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-lg text-zinc-400 dark:text-zinc-500 text-xs font-mono w-full min-h-[210px] flex items-center justify-center">
        No description provided.
      </div>
    );
  }

  const keywords = ['Feature', 'Background', 'Rule', 'Scenario Outline', 'Scenario', 'Given', 'When', 'Then', 'And', 'But', 'Examples'];
  const keywordRegex = new RegExp(`^\\s*(${keywords.join('|')})`, 'i');

  const cleanText = gherkinText.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
  const lines = cleanText.split('\n');

  return (
    <div className="mt-3 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-3.5 rounded-lg text-zinc-800 dark:text-zinc-200 text-xs leading-relaxed whitespace-pre-wrap font-mono w-full min-h-[210px] max-h-[320px] overflow-auto custom-scrollbar">
      {lines.map((line, index) => {
        const trimmedLine = line.trim();
        const match = trimmedLine.match(keywordRegex);

        if (match) {
          const keyword = match[1];
          const keywordIndex = line.toLowerCase().indexOf(keyword.toLowerCase());
          const indent = line.substring(0, keywordIndex);
          const restOfLine = line.substring(keywordIndex + keyword.length);

          return (
            <div key={index}>
              {indent}
              <span className="text-teal-700 dark:text-teal-400 font-semibold">{keyword}</span>
              <span className="text-zinc-800 dark:text-zinc-200">{restOfLine}</span>
            </div>
          );
        }
        if (trimmedLine.startsWith('|')) {
          return (
            <div key={index} className="text-amber-700 dark:text-amber-400">
              {line}
            </div>
          );
        }
        if (trimmedLine.startsWith('#')) {
          return (
            <div key={index} className="text-zinc-400 dark:text-zinc-500">
              {line}
            </div>
          );
        }
        if (trimmedLine.startsWith('@')) {
          return (
            <div key={index} className="text-sky-700 dark:text-sky-400 font-medium">
              {line}
            </div>
          );
        }
        return <div key={index}>{line}</div>;
      })}
    </div>
  );
};

export default GherkinViewer;
