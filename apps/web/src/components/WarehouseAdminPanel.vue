<script setup lang="ts">
import { ref } from "vue";
import { api, type Warehouse, type WarehouseNodeDraft } from "../services/api";

const props = defineProps<{ warehouse: Warehouse }>();
const emit = defineEmits<{ saved: [] }>();
const nodeId = ref("");
const edgeId = ref("");
const nodeDraft = ref<WarehouseNodeDraft>({ code: "", type: "STORAGE", x: 0, y: 0, label: "" });
const edgeDraft = ref({ fromNodeId: "", toNodeId: "", distanceMeters: 1 });
const saving = ref(false);
const error = ref("");
const notice = ref("");

function editNode(node: Warehouse["nodes"][number]) {
  nodeId.value = node.id;
  nodeDraft.value = { code: node.code, type: node.type, x: node.x, y: node.y, label: node.label };
}
function editEdge(edge: Warehouse["edges"][number]) {
  edgeId.value = edge.id;
  edgeDraft.value = { fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId, distanceMeters: edge.distanceMeters };
}
async function save(action: () => Promise<unknown>, message: string) {
  if (saving.value) return;
  saving.value = true;
  error.value = "";
  notice.value = "";
  try {
    await action();
    notice.value = message;
    emit("saved");
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : "Não foi possível salvar a alteração.";
  } finally {
    saving.value = false;
  }
}
function saveNode() {
  const id = nodeId.value;
  const draft = { ...nodeDraft.value, label: nodeDraft.value.label?.trim() || null };
  void save(async () => {
    if (id) await api.updateWarehouseNode(id, { code: draft.code, x: draft.x, y: draft.y, label: draft.label });
    else await api.createWarehouseNode(draft);
    nodeId.value = "";
    nodeDraft.value = { code: "", type: "STORAGE", x: 0, y: 0, label: "" };
  }, id ? "Posição atualizada; rotas pendentes foram invalidadas." : "Posição criada.");
}
function saveEdge() {
  const id = edgeId.value;
  void save(async () => {
    if (id) await api.updateWarehouseEdge(id, { distanceMeters: edgeDraft.value.distanceMeters });
    else await api.createWarehouseEdge(edgeDraft.value);
    edgeId.value = "";
    edgeDraft.value = { fromNodeId: "", toNodeId: "", distanceMeters: 1 };
  }, id ? "Conexão atualizada; rotas pendentes foram invalidadas." : "Conexão criada.");
}
function deactivateNode(id: string, code: string) {
  if (window.confirm(`Desativar a posição ${code}? O registro histórico será preservado.`)) {
    void save(() => api.updateWarehouseNode(id, { isActive: false }), "Posição desativada.");
  }
}
function deactivateEdge(id: string) {
  if (window.confirm("Desativar esta conexão dirigida? As rotas pendentes serão invalidadas.")) {
    void save(() => api.updateWarehouseEdge(id, { isActive: false }), "Conexão desativada.");
  }
}
</script>

<template>
  <section class="warehouse-admin" aria-labelledby="warehouse-admin-title">
    <div class="admin-heading">
      <div><h2 id="warehouse-admin-title">Gerenciar planta</h2><p class="muted">O grafo persistido é a referência do mapa e do motor. Conexões têm sentido; crie também a volta quando for permitida.</p></div>
      <span class="badge">{{ warehouse.nodes.length }} nós · {{ warehouse.edges.length }} conexões</span>
    </div>
    <p v-if="notice" role="status" class="notice success">{{ notice }}</p>
    <p v-if="error" role="alert" class="notice error">{{ error }}</p>
    <div class="admin-columns">
      <section>
        <h3>{{ nodeId ? "Editar posição" : "Nova posição" }}</h3>
        <form class="admin-form" @submit.prevent="saveNode">
          <label>Código<input v-model="nodeDraft.code" maxlength="80" required /></label>
          <label>Tipo<select v-model="nodeDraft.type" aria-label="Tipo" :disabled="Boolean(nodeId)"><option value="STORAGE">Armazenamento</option><option value="AISLE">Corredor</option><option value="INTERSECTION">Cruzamento</option></select></label>
          <label>X (m)<input v-model.number="nodeDraft.x" type="number" step="0.001" required /></label>
          <label>Y (m)<input v-model.number="nodeDraft.y" type="number" step="0.001" required /></label>
          <label class="wide">Rótulo<input v-model="nodeDraft.label" maxlength="120" /></label>
          <div class="admin-actions"><button class="btn primary" :disabled="saving">{{ saving ? "Salvando…" : nodeId ? "Salvar posição" : "Criar posição" }}</button><button v-if="nodeId" type="button" class="btn light" :disabled="saving" @click="nodeId = ''; nodeDraft = { code: '', type: 'STORAGE', x: 0, y: 0, label: '' }">Cancelar edição</button></div>
        </form>
        <ul class="admin-list"><li v-for="node in warehouse.nodes" :key="node.id"><span><strong>{{ node.code }}</strong><small>{{ node.type }} · ({{ node.x }}, {{ node.y }})</small></span><span class="admin-actions"><button class="btn light sm" :disabled="saving" @click="editNode(node)">Editar</button><button v-if="node.type !== 'ENTRY' && node.type !== 'EXIT'" class="btn danger sm" :disabled="saving" @click="deactivateNode(node.id, node.code)">Desativar</button></span></li></ul>
      </section>
      <section>
        <h3>{{ edgeId ? "Editar conexão" : "Nova conexão dirigida" }}</h3>
        <form class="admin-form" @submit.prevent="saveEdge">
          <label>De<select v-model="edgeDraft.fromNodeId" aria-label="De" required><option value="" disabled>Escolha um nó</option><option v-for="node in warehouse.nodes" :key="node.id" :value="node.id">{{ node.code }}</option></select></label>
          <label>Para<select v-model="edgeDraft.toNodeId" aria-label="Para" required><option value="" disabled>Escolha um nó</option><option v-for="node in warehouse.nodes" :key="node.id" :value="node.id">{{ node.code }}</option></select></label>
          <label>Distância (m)<input v-model.number="edgeDraft.distanceMeters" type="number" min="0.001" step="0.001" required /></label>
          <div class="admin-actions"><button class="btn primary" :disabled="saving">{{ saving ? "Salvando…" : edgeId ? "Salvar conexão" : "Criar conexão" }}</button><button v-if="edgeId" type="button" class="btn light" :disabled="saving" @click="edgeId = ''; edgeDraft = { fromNodeId: '', toNodeId: '', distanceMeters: 1 }">Cancelar edição</button></div>
        </form>
        <ul class="admin-list"><li v-for="edge in warehouse.edges" :key="edge.id"><span><strong>{{ warehouse.nodes.find(node => node.id === edge.fromNodeId)?.code }} → {{ warehouse.nodes.find(node => node.id === edge.toNodeId)?.code }}</strong><small>{{ edge.distanceMeters }} m</small></span><span class="admin-actions"><button class="btn light sm" :disabled="saving" @click="editEdge(edge)">Editar</button><button class="btn danger sm" :disabled="saving" @click="deactivateEdge(edge.id)">Desativar</button></span></li></ul>
      </section>
    </div>
  </section>
</template>

<style scoped>
.warehouse-admin { border-top: 1px solid var(--line); padding: 18px; }
.admin-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.admin-heading h2,.admin-columns h3 { margin:0 0 6px; }
.admin-heading p { max-width:68ch; margin:0 0 14px; }
.admin-columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:24px; }
.admin-columns > section { min-width:0; }
.admin-form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; padding:12px; background:var(--surface-alt); border:1px solid var(--line); border-radius:var(--radius); }
.admin-form label { display:grid; gap:4px; }
.admin-form .wide,.admin-actions { grid-column:1/-1; }
.admin-actions { display:flex; flex-wrap:wrap; gap:8px; }
.admin-list { list-style:none; padding:0; margin:8px 0 0; max-height:260px; overflow:auto; }
.admin-list li { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 0; border-bottom:1px solid var(--line); }
.admin-list small { display:block; color:var(--muted); }
@media(max-width:900px) { .admin-columns { grid-template-columns:1fr; } }
</style>
