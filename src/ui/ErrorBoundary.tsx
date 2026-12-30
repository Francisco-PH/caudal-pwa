import { Component, type ComponentChildren } from 'preact';
import { toBackup } from '../domain/io';
import { store } from '../state/store';
import { ask, go } from './kit';

/**
 * Si una pantalla falla al dibujarse (p. ej. datos inesperados), la app no queda en blanco:
 * ofrece exportar un respaldo y volver a la última instantánea sin pasar por ninguna pantalla.
 */
export class ErrorBoundary extends Component<{ children: ComponentChildren; resetKey: string }, { error: Error | null }> {
  override state = { error: null as Error | null };
  override componentDidCatch(error: Error) {
    this.setState({ error });
  }
  override componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  private exportNow = () => {
    const blob = new Blob([JSON.stringify(toBackup(store.ds))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'caudal-respaldo-emergencia.json';
    a.click();
  };
  private restoreLast = async () => {
    const list = await store.listSnapshots();
    if (!list[0]) return;
    if (!ask(`¿Volver a la instantánea del ${new Date(list[0].id).toLocaleString('es-MX')}?`)) return;
    await store.restoreSnapshot(list[0].id);
    this.setState({ error: null });
  };
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div class="page" role="alert">
        <div class="topbar"><h1>Algo no salió bien</h1></div>
        <p class="soft">Esta pantalla no pudo mostrarse. Tus datos siguen guardados. Puedes exportar un respaldo o volver al último punto de recuperación.</p>
        <p class="muted" style={{ fontSize: 13 }}>{this.state.error.message}</p>
        <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
          <button class="btn" onClick={this.exportNow}>Exportar respaldo</button>
          <button class="btn" onClick={this.restoreLast}>Restaurar última instantánea</button>
          <button class="btn accent" onClick={() => { go('inicio'); this.setState({ error: null }); }}>Ir a Inicio</button>
        </div>
      </div>
    );
  }
}
