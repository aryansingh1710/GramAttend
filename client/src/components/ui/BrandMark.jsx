export function BrandMark({ size = 'md', className = '' }) {
  const sizeClass = size === 'lg' ? 'h-14 w-14 rounded-lg' : size === 'sm' ? 'h-9 w-9 rounded-lg' : 'h-11 w-11 rounded-lg';

  return (
    <span className={`inline-grid shrink-0 place-items-center bg-primary text-on-primary ${sizeClass} ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className={size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 9 9-5 9 5v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z" />
        <path d="M9 20v-6h6v6M8 10h.01M12 10h.01M16 10h.01" />
      </svg>
    </span>
  );
}
