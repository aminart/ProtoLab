import { Component, type ReactNode } from "react";

/**
 * Keeps one broken part from taking the whole page down: a screen whose data the player cannot
 * draw shows a message, the rest of the editor keeps working.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode; resetKey?: unknown }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("ProtoLab :", error);
  }

  componentDidUpdate(previous: { resetKey?: unknown }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback ?? (
      <div role="alert" className="m-4 rounded-lg bg-warning-soft p-4 text-[13px] text-warning-text">
        Cet écran n’a pas pu être affiché. Le reste du projet fonctionne ; réimportez la maquette ou annulez le dernier changement (Ctrl+Z).
      </div>
    );
  }
}
