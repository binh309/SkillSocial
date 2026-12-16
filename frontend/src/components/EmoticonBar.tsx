const EMOTICONS = [':)', ':D', '<3', ';)', ':P', '^_^'] as const;

interface EmoticonBarProps {
  onInsert: (emoticon: string) => void;
  compact?: boolean;
}

export function EmoticonBar({ onInsert, compact = false }: EmoticonBarProps) {
  return (
    <div
      className={`emoticon-bar ${compact ? 'compact' : ''}`}
      role="group"
      aria-label="Insert emoticon"
    >
      <span className="emoticon-label">Emoticons:</span>
      {EMOTICONS.map((emo) => (
        <button
          key={emo}
          type="button"
          className="emoticon-btn"
          onClick={() => onInsert(emo)}
          title={`Insert ${emo}`}
        >
          {emo}
        </button>
      ))}
    </div>
  );
}
