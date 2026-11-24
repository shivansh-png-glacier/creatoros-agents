// The CreatorOS user guide, opened from the "Guide" link in the app nav
// and from the landing page's "How it works" section. Same five steps in
// both places, so the guide is one source of truth.

const STEPS = [
  {
    title: 'Enter your idea',
    body: 'In the Studio, describe your topic in a sentence or two, then add your audience, platform, goal, and tone. The more specific the idea, the more specific the campaign.'
  },
  {
    title: 'Generate the campaign',
    body: 'Hit "Generate campaign". CreatorOS writes three hooks, a full caption, three content angles, a call to action, and a thumbnail headline — shaped around your inputs, not generic filler.'
  },
  {
    title: 'Review and make it yours',
    body: 'Read through the result, copy what you like with the Copy buttons, and edit the wording in your own voice before you post. The AI gives you the draft; you keep the final say.'
  },
  {
    title: 'Design the thumbnail',
    body: 'Open the Thumbnail editor to generate a background image, place your headline, pick a colour and style, and choose the format for your platform. Export it as a PNG.'
  },
  {
    title: 'Save and export',
    body: 'Sign in to save the campaign to My campaigns, where you can reopen it later. Or download the PDF brief — the whole campaign, thumbnail included, in one shareable file.'
  }
];

const TIPS = [
  'Guests get 2 free generations. Sign in for unlimited generations and saved campaigns.',
  'Every saved campaign adds to the community counter on the landing page.',
  'Short, specific topics work best — "meal prep for busy students" beats "food content".',
  'Try the same idea with a different platform or tone to see how the campaign changes.'
];

export default function GuideModal({ onClose }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal guide-modal" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">User guide</span>
        <h2>How CreatorOS works</h2>
        <p className="modal-sub">
          One idea in, a whole campaign out — in five steps.
        </p>

        <ol className="guide-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="guide-step-num">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <h3 className="guide-tips-head">Good to know</h3>
        <ul className="guide-tips">
          {TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
