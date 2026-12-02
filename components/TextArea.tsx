import React from 'react';

type TextAreaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const TextArea: React.FC<TextAreaProps> = ({ className = '', ...props }) => {
  return (
    <textarea
      {...props}
      className={`w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-lg px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 dark:focus:border-teal-500 outline-none transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    />
  );
};

export default TextArea;
