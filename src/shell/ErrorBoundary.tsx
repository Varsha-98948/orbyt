import { Component, type ReactNode } from 'react'
import { StartError } from './StartStates'

/** Shown instead of a blank screen if part of the interface fails. */
export class ErrorBoundary extends Component<{ children: ReactNode; inline?: boolean }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error(error)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <StartError
        inline={this.props.inline}
        message="This screen stopped working. Text you typed is kept in this browser. Reload to carry on."
        action="Reload" onRetry={() => window.location.reload()}
      />
    )
  }
}
