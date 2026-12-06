import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

function App(): React.JSX.Element {
  return (
    <div className="shell">
      <header>
        <span className="brand"><span className="brand-mark" aria-hidden="true">C</span>Context Overlay</span>
        <span className="service">ChatGPT</span>
      </header>
      <main>
        <span className="eyebrow">A little space for your best work</span>
        <h1>Your context, close at hand.</h1>
        <p className="intro">A desktop home for ChatGPT, your project notes, and the instructions you use again and again.</p>
        <section className="status" aria-labelledby="status-title">
          <span className="status-dot" aria-hidden="true" />
          <div>
            <h2 id="status-title">The foundation is ready</h2>
            <p>This is the first desktop build. ChatGPT sign-in, saved workspaces, and overlay controls will arrive in the next steps.</p>
          </div>
        </section>
        <div className="details"><span>Made for Windows</span><span>Your existing ChatGPT account</span><span>No API key</span></div>
      </main>
      <footer>Context Overlay <span>Development preview · Step 1 of 10</span></footer>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Application root is missing')
createRoot(root).render(<React.StrictMode><App /></React.StrictMode>)
