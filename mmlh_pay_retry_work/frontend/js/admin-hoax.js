(() => {
  'use strict';
  // This public decoy is intentionally isolated. It never sends requests to the store API.
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(regs => regs.filter(reg => {
    try { return new URL(reg.scope).pathname.replace(/\/$/, '').endsWith('/admin'); } catch { return false; }
  }).forEach(reg => reg.unregister())).catch(() => {});

  const app = document.getElementById('app');
  const year = new Date().getFullYear();
  const money = value => `KSh ${Number(value).toLocaleString('en-KE')}`;
  const orders = [
    ['#MML-2841','Amina Wanjiku','CURREN 8395 Chronograph','KSh 4,850','05 Dec 2026','Processing','s-processing'],
    ['#MML-2840','Brian Mwangi','NAVIFORCE NF7105','KSh 5,200','05 Dec 2026','Confirmed','s-confirmed'],
    ['#MML-2839','Faith Njeri','Rose Gold Classic Watch','KSh 3,650','04 Dec 2026','Dispatched','s-dispatched'],
    ['#MML-2838','Kevin Otieno','Oud Signature Eau de Parfum','KSh 6,900','04 Dec 2026','Delivered','s-delivered'],
    ['#MML-2837','Sharon Wambui','POEDAGAR Automatic','KSh 5,450','03 Dec 2026','New','s-new'],
    ['#MML-2836','David Kimani','Silver Mesh Timepiece','KSh 4,250','03 Dec 2026','Cancelled','s-cancelled']
  ];
  const products = [
    ['CURREN 8395 Luxury Sport Chronograph','Timepieces','KSh 4,850','28','⌚'],
    ['NAVIFORCE NF7105 Classic Watch','Timepieces','KSh 5,200','19','⌚'],
    ['Rose Oud Signature','Scents','KSh 6,900','14','◈'],
    ['POEDAGAR Automatic Series','Timepieces','KSh 5,450','11','⌚'],
    ['Amber Noir Eau de Parfum','Scents','KSh 5,800','9','◈']
  ];
  const nav = [
    ['OVERVIEW',[['Dashboard','▦'],['Analytics','◷']]],
    ['COMMERCE',[['Orders','▤'],['Products','◇'],['Inventory','▥'],['Customers','♙']]],
    ['STORE',[['Collections','▧'],['Brands','✧'],['Promotions','◇'],['Delivery','➤']]],
    ['MANAGEMENT',[['Team access','♧'],['Activity log','◴'],['Settings','⚙']]]
  ];
  let active = 'Dashboard';
  let toastTimer;
  const safe = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function showToast(message) {
    document.querySelector('.toast')?.remove();
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = message; document.body.append(el);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 2600);
  }
  function orderRows(filter='') {
    return orders.filter(row => row.join(' ').toLowerCase().includes(filter.toLowerCase())).map(row => `<tr><td class="order-id">${row[0]}</td><td><strong>${safe(row[1])}</strong></td><td>${safe(row[2])}</td><td>${row[3]}</td><td>${row[4]}</td><td><span class="status ${row[6]}">${row[5]}</span></td><td><button class="view-link" data-action="order">View</button></td></tr>`).join('');
  }
  function shell() {
    const groups = nav.map(([label, items]) => `<div class="nav-label">${label}</div>${items.map(([name, icon]) => `<button class="nav-link ${active===name?'active':''}" data-page="${safe(name)}"><span class="nav-icon">${icon}</span>${safe(name)}</button>`).join('')}`).join('');
    app.innerHTML = `<div class="app-shell"><aside class="sidebar" id="sidebar"><div class="brand"><img src="/assets/images/mm-luxe-house-logo.png" alt=""><div><strong>M&amp;M Luxe House</strong><small>ADMINISTRATION</small></div></div><nav>${groups}</nav><div class="side-bottom"><span class="avatar">MM</span><div><strong>Store Administrator</strong><small>Administrator</small></div></div></aside><main class="main"><header class="topbar"><button class="mobile-menu" id="mobile-menu" aria-label="Open menu">☰</button><div class="crumb">Workspace&nbsp; / &nbsp;<b id="crumb">${safe(active)}</b></div><div class="top-actions"><span class="top-pill"><span class="status-dot"></span> Store online</span><button class="top-icon" id="notifications" aria-label="Notifications">♧</button><span class="avatar">MM</span></div></header><section class="content" id="content"></section></main></div>`;
    document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => { active = button.dataset.page; dashboard(); }));
    document.getElementById('mobile-menu').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
    document.getElementById('notifications').addEventListener('click', () => showToast('You are all caught up.'));
  }
  function dashboardContent() {
    return `<div class="page-head"><div><h1>Good afternoon</h1><p>Here’s what’s happening with your store today.</p></div><div class="head-actions"><button class="btn btn-light" data-action="export">↓ Export report</button><button class="btn btn-gold" data-action="add">＋ Add product</button></div></div><div class="grid-stats"><article class="stat"><div class="stat-top">Total revenue <span class="stat-icon">◈</span></div><div class="stat-value">${money(284650)}</div><div class="stat-foot"><span class="up">↗ 12.8%</span> vs last month</div></article><article class="stat"><div class="stat-top">Orders <span class="stat-icon">▤</span></div><div class="stat-value">148</div><div class="stat-foot"><span class="up">↗ 8.4%</span> vs last month</div></article><article class="stat"><div class="stat-top">Products <span class="stat-icon">◇</span></div><div class="stat-value">86</div><div class="stat-foot">Across 2 collections</div></article><article class="stat"><div class="stat-top">Customers <span class="stat-icon">♙</span></div><div class="stat-value">1,204</div><div class="stat-foot"><span class="up">↗ 5.2%</span> new customers</div></article></div><div class="panel-grid"><article class="panel"><div class="panel-head"><h2>Sales overview</h2><span>Last 7 days&nbsp; ▾</span></div><div class="chart">${[38,58,46,77,62,91,72].map((v,i)=>`<div class="bar-wrap"><div class="bar ${i%2?'alt':''}" style="height:${v}%"></div><span class="bar-label">${['29 Nov','30 Nov','01 Dec','02 Dec','03 Dec','04 Dec','05 Dec'][i]}</span></div>`).join('')}</div><div class="legend"><span><i></i>Revenue</span><span><i class="alt"></i>Orders</span></div></article><article class="panel"><div class="panel-head"><h2>Recent activity</h2><span>View all →</span></div><div class="activity"><div class="activity-row"><i class="activity-dot"></i><div><strong>New order received</strong><small>Order #MML-2841 · 12 min ago</small></div></div><div class="activity-row"><i class="activity-dot"></i><div><strong>Product stock updated</strong><small>CURREN 8395 · 48 min ago</small></div></div><div class="activity-row"><i class="activity-dot"></i><div><strong>Order dispatched</strong><small>Order #MML-2839 · 2 hours ago</small></div></div><div class="activity-row"><i class="activity-dot"></i><div><strong>New customer registered</strong><small>Today · 10:24 AM</small></div></div></div></article></div><article class="panel table-panel"><div class="panel-head"><div><h2>Recent orders</h2><span>Latest activity across your store</span></div><div class="table-tools"><input class="search" id="order-search" placeholder="Search orders or customers…" aria-label="Search orders"></div></div><div class="table-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody id="order-rows">${orderRows()}</tbody></table></div><p class="section-note">Showing recent activity · Updated moments ago</p></article>`;
  }
  function listContent(title, subtitle, headers, rows) {
    return `<div class="page-head"><div><h1>${safe(title)}</h1><p>${safe(subtitle)}</p></div><div class="head-actions"><button class="btn btn-light" data-action="export">↓ Export</button><button class="btn btn-gold" data-action="add">＋ Add ${title==='Orders'?'order':title==='Products'?'product':'new'}</button></div></div><article class="panel table-panel"><div class="panel-head"><h2>${safe(title)} overview</h2><div class="table-tools"><input class="search" id="generic-search" placeholder="Search ${safe(title.toLowerCase())}…"></div></div><div class="table-scroll"><table><thead><tr>${headers.map(h=>`<th>${safe(h)}</th>`).join('')}</tr></thead><tbody id="generic-rows">${rows}</tbody></table></div></article>`;
  }
  function pageContent() {
    if (active === 'Orders') return listContent('Orders','Review and manage customer orders.',['Order','Customer','Items','Total','Date','Status',''],orderRows());
    if (active === 'Products') return listContent('Products','Manage your timepieces and fragrance catalogue.',['Product','Collection','Price','Stock',''],products.map(p=>`<tr><td><div class="product-cell"><span class="product-thumb">${p[4]}</span><strong>${safe(p[0])}</strong></div></td><td>${p[1]}</td><td>${p[2]}</td><td>${p[3]} units</td><td><button class="view-link" data-action="product">Manage</button></td></tr>`).join(''));
    const info = {
      'Analytics':['Analytics','Sales performance and store insights.',['Gross sales','Orders','Average order value'],[['KSh 284,650','148','KSh 1,923']]],
      'Inventory':['Inventory','Stock levels across your catalogue.',['Product','SKU','Available','Status'],[['CURREN 8395','MML-W-08395','28','In stock'],['NAVIFORCE NF7105','MML-W-NF7105','19','In stock'],['Rose Oud Signature','MML-S-ROUD','14','In stock']]],
      'Customers':['Customers','Customer directory and engagement.',['Customer','Email','Orders','Lifetime value'],[['Amina Wanjiku','amina@example.test','6','KSh 24,500'],['Brian Mwangi','brian@example.test','4','KSh 18,200'],['Faith Njeri','faith@example.test','3','KSh 12,600']]],
      'Collections':['Collections','Organise the products in your store.',['Collection','Products','Visibility'],[['Timepieces','54','Published'],['Scents','32','Published']]],
      'Brands':['Brands','Manage the brands displayed in your shop.',['Brand','Products','Status'],[['CURREN','12','Active'],['NAVIFORCE','8','Active'],['POEDAGAR','7','Active']]],
      'Promotions':['Promotions','Campaigns and promotional placements.',['Campaign','Type','Status'],[['Holiday Edit','Collection feature','Scheduled'],['December Selection','Homepage feature','Active']]],
      'Delivery':['Delivery','Delivery zones and fulfilment overview.',['Zone','Method','Fee','Status'],[['Nairobi','Express','KSh 250','Active'],['Other counties','Standard','KSh 350','Active']]],
      'Team access':['Team access','Workspace roles and team permissions.',['Team member','Role','Status'],[['Store Administrator','Administrator','Active'],['Operations Team','Order manager','Active']]],
      'Activity log':['Activity log','Recent changes in the workspace.',['Event','User','Date'],[['Order status updated','Store Administrator','05 Dec 2026'],['Product stock adjusted','Operations Team','05 Dec 2026']]],
      'Settings':['Settings','Workspace preferences and store configuration.',['Setting','Current value','Status'],[['Store currency','KES · Kenyan Shilling','Active'],['Store timezone','Africa/Nairobi','Active'],['Customer notifications','Enabled','Active']]]
    }[active];
    if (!info) return dashboardContent();
    const rows = info[3].map(row=>`<tr>${row.map((cell,i)=>`<td>${i===0?`<strong>${safe(cell)}</strong>`:safe(cell)}</td>`).join('')}</tr>`).join('');
    return listContent(info[0],info[1],info[2],rows);
  }
  function dashboard() {
    shell();
    document.getElementById('crumb').textContent = active;
    document.getElementById('content').innerHTML = active==='Dashboard' ? dashboardContent() : pageContent();
    const orderSearch = document.getElementById('order-search');
    if(orderSearch) orderSearch.addEventListener('input',e=>{document.getElementById('order-rows').innerHTML=orderRows(e.target.value);});
    const genericSearch = document.getElementById('generic-search');
    if(genericSearch) genericSearch.addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('#generic-rows tr').forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(q));});
    document.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',()=>{
      const action=button.dataset.action;
      if(action==='export') showToast('Your report is being prepared.');
      else if(action==='add') showToast('New item panel opened.');
      else if(action==='order') showToast('Order details loaded.');
      else showToast('Product details loaded.');
    }));
  }
  document.addEventListener('DOMContentLoaded',()=>{
    document.getElementById('year').textContent=year;
    document.getElementById('enter-workspace').addEventListener('click',dashboard);
  });
})();
