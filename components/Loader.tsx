import React from 'react';

interface LoaderProps {
  size?: 'sm' | 'md' | 'lg';
}

const Loader: React.FC<LoaderProps> = ({ size = 'sm' }) => {
  if (size === 'lg') {
    return (
      <div className="flex justify-center items-center p-8">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-zinc-200 dark:border-zinc-800 border-t-teal-600 dark:border-t-teal-400" />
      </div>
    );
  }

  const dim = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  return (
    <span
      className={`inline-block animate-spin rounded-full ${dim} border-2 border-current border-t-transparent shrink-0`}
      aria-hidden="true"
    />
  );
};

export default Loader;
