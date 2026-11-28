<script setup lang="ts">
import { ref } from 'vue';
import { auth } from '../services/auth';

const emit = defineEmits<{ (e: 'logged-in'): void }>();

const username = ref('');
const password = ref('');
const error    = ref('');
const busy     = ref(false);
const showPass = ref(false);

async function handleLogin() {
  if (busy.value) return;
  error.value = '';
  if (!username.value.trim() || !password.value) {
    error.value = 'Preencha usuário e senha.';
    return;
  }
  busy.value = true;
  try {
    await auth.login(username.value, password.value);
    emit('logged-in');
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Erro ao autenticar.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login-backdrop">
    <div class="login-card" role="main" aria-labelledby="login-title">
      <div class="login-brand">
        <span class="logo-mark">SP</span>
        <div class="login-brand-text">
          <span class="brand-title">SmartPick WMS</span>
          <span class="brand-sub">Gestão Logística · Telecontrol</span>
        </div>
      </div>

      <h1 id="login-title" class="login-title">Acesso ao sistema</h1>
      <p class="login-sub muted">Insira suas credenciais para continuar</p>

      <form class="login-form" @submit.prevent="handleLogin" novalidate>
        <div class="login-field">
          <label for="login-username">Usuário</label>
          <input
            id="login-username"
            v-model="username"
            type="text"
            autocomplete="username"
            placeholder="ex.: admin, gestor ou operador"
            :disabled="busy"
            required
            autofocus
          />
        </div>

        <div class="login-field">
          <label for="login-password">Senha</label>
          <div class="password-wrap">
            <input
              id="login-password"
              v-model="password"
              :type="showPass ? 'text' : 'password'"
              autocomplete="current-password"
              placeholder="Senha"
              :disabled="busy"
              required
            />
            <button
              type="button"
              class="toggle-pass"
              :aria-label="showPass ? 'Ocultar senha' : 'Mostrar senha'"
              @click="showPass = !showPass"
            >{{ showPass ? '🙈' : '👁' }}</button>
          </div>
        </div>

        <div v-if="error" class="login-error" role="alert">
          {{ error }}
        </div>

        <button
          type="submit"
          class="btn primary login-btn"
          :disabled="busy"
        >
          {{ busy ? 'Autenticando…' : 'Entrar' }}
        </button>
      </form>

      <div class="login-hints">
        <p class="muted">Usuários padrão do sistema:</p>
        <div class="hint-row">
          <span class="pill">admin</span>
          <span>Acesso total — gestão e operação</span>
        </div>
        <div class="hint-row">
          <span class="pill">gestor</span>
          <span>Gestão — produtos, pedidos e histórico</span>
        </div>
        <div class="hint-row">
          <span class="pill">operador</span>
          <span>Operação — coleta e mapa</span>
        </div>
      </div>

      <footer class="login-footer muted">
        SmartPick · Ambiente local
      </footer>
    </div>
  </div>
</template>

<style scoped>
.login-backdrop {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg, #f0f2f5);
  padding: 1rem;
}

.login-card {
  background: var(--surface, #fff);
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  box-shadow: 0 4px 24px rgba(0,0,0,.08);
  padding: 2.5rem 2rem;
  width: 100%;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

/* Brand */
.login-brand {
  display: flex;
  align-items: center;
  gap: .75rem;
  margin-bottom: .25rem;
}
.logo-mark {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 8px;
  background: var(--accent, #2563eb);
  color: #fff;
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: .05em;
  flex-shrink: 0;
}
.login-brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}
.brand-title { font-weight: 700; font-size: .95rem; }
.brand-sub   { font-size: .75rem; color: var(--muted, #64748b); }

/* Headings */
.login-title {
  font-size: 1.3rem;
  font-weight: 700;
  margin: 0;
}
.login-sub { margin: -.75rem 0 0; font-size: .85rem; }

/* Form */
.login-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.login-field {
  display: flex;
  flex-direction: column;
  gap: .35rem;
}
.login-field label {
  font-size: .85rem;
  font-weight: 600;
  color: var(--fg, #1e293b);
}
.login-field input {
  padding: .6rem .75rem;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  font-size: .95rem;
  outline: none;
  background: var(--input-bg, #f8fafc);
  color: var(--fg, #1e293b);
  transition: border-color .15s;
  width: 100%;
  box-sizing: border-box;
}
.login-field input:focus {
  border-color: var(--accent, #2563eb);
  background: var(--surface, #fff);
}
.login-field input:disabled { opacity: .6; cursor: not-allowed; }

.password-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.password-wrap input { padding-right: 2.5rem; }
.toggle-pass {
  position: absolute;
  right: .5rem;
  background: none;
  border: none;
  cursor: pointer;
  font-size: 1rem;
  padding: .2rem;
  line-height: 1;
  color: var(--muted, #64748b);
}

/* Error */
.login-error {
  padding: .6rem .75rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
  color: #dc2626;
  font-size: .88rem;
}

/* Login button */
.login-btn {
  margin-top: .25rem;
  padding: .7rem;
  font-size: 1rem;
  font-weight: 600;
  border-radius: 8px;
}

/* Hints */
.login-hints {
  border-top: 1px solid var(--border, #e2e8f0);
  padding-top: 1rem;
  display: flex;
  flex-direction: column;
  gap: .5rem;
}
.login-hints p { margin: 0; font-size: .8rem; }
.hint-row {
  display: flex;
  align-items: center;
  gap: .5rem;
  font-size: .82rem;
  color: var(--fg, #1e293b);
}
.hint-row .pill {
  font-size: .75rem;
  padding: .15rem .45rem;
  background: var(--accent-muted, #eff6ff);
  color: var(--accent, #2563eb);
  border-radius: 999px;
  font-weight: 600;
  min-width: 4.5rem;
  text-align: center;
}

/* Footer */
.login-footer {
  font-size: .78rem;
  text-align: center;
  border-top: 1px solid var(--border, #e2e8f0);
  padding-top: .75rem;
}
</style>
