import { useState } from 'react';

const STAR = 'M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z';

// Animated Autism Pathways brand mark: the logo icon floating gently, with a
// few sparkles twinkling around it. Falls back to a puzzle badge until the
// real logo is added at portal/public/logo-icon.png.
export default function BrandMark() {
  const [failed, setFailed] = useState(false);
  return (
    <div className="brandmark">
      <svg className="spark s1" width="15" height="15" viewBox="0 0 24 24"><path d={STAR} /></svg>
      <svg className="spark s2" width="10" height="10" viewBox="0 0 24 24"><path d={STAR} /></svg>
      <svg className="spark s3" width="12" height="12" viewBox="0 0 24 24"><path d={STAR} /></svg>
      <div className="brandmark-inner">
        {failed ? (
          <div className="brandmark-fallback">🧩</div>
        ) : (
          <img
            className="brandmark-logo"
            src="/logo-icon.png"
            alt="Autism Pathways"
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </div>
  );
}
