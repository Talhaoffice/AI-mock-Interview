export function Button({ variant = "primary", arrow = false, className = "", children, type = "button", ...props }) {
  return <button type={type} className={`ui-button ui-button-${variant} ${className}`.trim()} {...props}><span>{children}</span>{arrow && <span className="button-arrow" aria-hidden="true">→</span>}</button>;
}

export function Card({ as: Element = "section", className = "", children, ...props }) {
  return <Element className={`ui-surface ${className}`.trim()} {...props}>{children}</Element>;
}

export function Badge({ children, className = "" }) {
  return <span className={`ui-badge ${className}`.trim()}>{children}</span>;
}

export function ProgressBar({ value, max = 100, label, segments = 0, className = "" }) {
  const safeValue = Math.max(0, Math.min(value, max));
  if (segments > 0) return <div className={`ui-progress ui-progress-segments ${className}`} role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax={max} aria-valuenow={safeValue}>{Array.from({ length: segments }, (_, index) => <i key={index} className={index < safeValue ? "is-filled" : ""} />)}</div>;
  return <div className={`ui-progress ${className}`} role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax={max} aria-valuenow={safeValue}><span style={{ width: `${(safeValue / max) * 100}%` }} /></div>;
}
