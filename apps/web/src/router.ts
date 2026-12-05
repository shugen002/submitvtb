import { createRouter, createWebHistory } from 'vue-router'
import { loadMe, session } from './composables/session'
import Home from './views/Home.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: Home },
    { path: '/new', name: 'new', component: () => import('./views/Edit.vue') },
    { path: '/edit/:file', name: 'edit', component: () => import('./views/Edit.vue'), props: true },
    { path: '/drafts', name: 'drafts', component: () => import('./views/Drafts.vue') },
    { path: '/status', name: 'status', component: () => import('./views/Status.vue') },
    { path: '/login', name: 'login', component: () => import('./views/Login.vue') },
    { path: '/review', name: 'review', component: () => import('./views/Review.vue'), meta: { auth: 'reviewer' } },
    {
      path: '/review/:id',
      name: 'review-detail',
      component: () => import('./views/ReviewDetail.vue'),
      props: true,
      meta: { auth: 'reviewer' },
    },
    { path: '/admin', name: 'admin', component: () => import('./views/Admin.vue'), meta: { auth: 'admin' } },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach(async (to) => {
  if (!to.meta.auth) return true
  await loadMe()
  if (!session.me?.reviewer) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta.auth === 'admin' && session.me.reviewer.role !== 'admin') {
    return { name: 'home' }
  }
  return true
})
