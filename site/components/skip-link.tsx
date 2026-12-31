/** The first focusable element of a page: jumps past the navigation to the content. Visible only when focused. */
export function SkipLink({ target }: { target: string }) {
  return (
    <a
      href={`#${target}`}
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:bg-fd-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium"
    >
      Skip to content
    </a>
  );
}
