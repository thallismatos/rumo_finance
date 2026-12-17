// Faz o Rumo funcionar FORA do Claude (abrindo index.html no navegador / VS Code Live Server).
// - Sem banco da nuvem: o app usa o localStorage do navegador (dados só neste navegador).
// - Downloads (backup JSON, CSV, Excel): baixa o arquivo pelo navegador.
// Na v2 (Supabase) este arquivo deixa de existir.
window.claude = {
  use: async (nome) => {
    if (nome === 'downloads') {
      return {
        save: async ({ filename, data }) => {
          const blob = data instanceof Blob ? data : new Blob([data]);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        },
      };
    }
    return null; // 'db' e 'user' indisponíveis -> o app cai no localStorage
  },
};
