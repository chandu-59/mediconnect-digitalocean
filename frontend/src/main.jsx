import React from 'react'
import ReactDOM from 'react-dom/client'
import './styles.css'
import App from './App'
import './styles/Theme.css'

if (localStorage.getItem('appearance') === 'dark') document.documentElement.dataset.theme = 'dark'

// A missing route module otherwise unmounts the entire app. A full reload
// fetches the current entry page and restores the existing signed-in session.
class AppErrorBoundary extends React.Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="container-sm">
        <section className="card" role="alert">
          <h2>This screen couldn’t load</h2>
          <p>Check your connection and reload MediConnect.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </section>
      </main>
    )
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
)
