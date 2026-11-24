import { useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase.js';

export default function AuthPanel({ mode, setMode, onClose }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!supabaseConfigured) {
      setError('Sign-in is not set up yet — add your Supabase details to the frontend environment first.');
      return;
    }
    if (password.length < 6) {
      setError('Your password needs to be at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw signUpError;
        // If email confirmation is on, there is no session yet.
        if (!data.session) {
          setNotice('Account created — check your inbox for a confirmation link, then sign in.');
        } else {
          onClose();
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal auth-modal" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</span>
        <h2>{mode === 'signup' ? 'Join CreatorOS' : 'Sign in to CreatorOS'}</h2>
        <p className="modal-sub">
          {mode === 'signup'
            ? 'Save campaigns, revisit them anytime, and keep your work in one place.'
            : 'Pick up where you left off — your saved campaigns are waiting.'}
        </p>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </label>

          {error && <p className="alert alert-error">{error}</p>}
          {notice && <p className="alert alert-ok">{notice}</p>}

          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <button
          className="link-btn"
          onClick={() => {
            setError('');
            setNotice('');
            setMode(mode === 'signup' ? 'signin' : 'signup');
          }}
        >
          {mode === 'signup'
            ? 'Already have an account? Sign in'
            : "Don't have an account yet? Create one"}
        </button>
      </div>
    </div>
  );
}
