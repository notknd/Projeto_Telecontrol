<script setup lang="ts">
import { ref, computed } from 'vue';
import { auth } from './services/auth';
import SmartPickApp from './SmartPickApp.vue';
import LoginView from './components/LoginView.vue';

const user = ref(auth.getUser());
const isAuthenticated = computed(() => !!user.value);

function handleLoggedIn() {
  user.value = auth.getUser();
}

function handleLogout() {
  auth.logout();
  user.value = null;
}
</script>

<template>
  <LoginView v-if="!isAuthenticated" @logged-in="handleLoggedIn" />
  <SmartPickApp v-else :current-user="user!" @logout="handleLogout" />
</template>
