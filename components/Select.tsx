import React from 'react';

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

const Select: React.FC<SelectProps> = ({ className = '', children, ...props }) => {
  return (
    <select
      {...props}
      className={`w-full bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 rounded-lg px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 dark:focus:border-teal-500 outline-none transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${className}`}
    >
      {children}
    </select>
  );
};

export default Select;
