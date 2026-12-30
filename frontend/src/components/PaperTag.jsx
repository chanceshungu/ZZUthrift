// The paper thrift tag. It swings on its string when it appears, and a sale stamps it.
export default function PaperTag({ children, stamp, className = '', ...rest }) {
  return (
    <div className={`paper-tag ${className}${stamp ? ' stamped' : ''}`} {...rest}>
      <div className="paper">{children}</div>
      {stamp && <span className="stamp" aria-hidden="true">{stamp}</span>}
    </div>
  )
}
