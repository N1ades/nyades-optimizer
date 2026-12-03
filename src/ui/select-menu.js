// Keep native selects as the form controls and use one themed list for their open state.
export function installSelectMenu(root) {
  const menu=document.createElement('div')
  menu.className='select-menu'
  menu.id='workbench-options'
  menu.setAttribute('role','listbox')
  menu.setAttribute('popover','manual')
  menu.tabIndex=-1
  let owner,active=-1,search='',lastKey=0

  function close(restoreFocus=false){
    if(!owner)return
    const select=owner
    owner=null
    menu.hidePopover()
    select.removeAttribute('aria-controls')
    select.removeAttribute('aria-expanded')
    if(restoreFocus && select.isConnected)select.focus({preventScroll:true})
  }
  function highlight(index){
    if(index<0||index>=menu.children.length)return
    menu.children[active]?.classList.remove('highlight')
    active=index
    const item=menu.children[index]
    item.classList.add('highlight')
    menu.setAttribute('aria-activedescendant',item.id)
    item.scrollIntoView({block:'nearest'})
  }
  function open(select){
    if(select.disabled)return
    close()
    owner=select;active=-1;search=''
    menu.replaceChildren()
    menu.setAttribute('aria-label',select.getAttribute('aria-label')||select.labels?.[0]?.textContent.trim()||'Options')
    for(const option of select.options){
      const item=document.createElement('div')
      item.id='workbench-option-'+option.index
      item.setAttribute('role','option')
      item.setAttribute('aria-selected',String(option.selected))
      if(option.disabled)item.setAttribute('aria-disabled','true')
      item.textContent=option.dataset.label||option.text
      menu.append(item)
    }
    select.closest('dialog[open]')?.append(menu)
    if(!menu.isConnected)document.body.append(menu)
    select.setAttribute('aria-expanded','true')
    select.setAttribute('aria-controls',menu.id)
    const box=select.getBoundingClientRect()
    menu.style.minWidth=Math.min(innerWidth-16,Math.max(100,box.width))+'px'
    menu.style.maxHeight='min(320px, 50dvh)'
    menu.showPopover()
    const above=box.top-10,below=innerHeight-box.bottom-10
    const up=below<menu.offsetHeight&&above>below
    menu.style.maxHeight=Math.min(320,Math.max(40,up?above:below))+'px'
    menu.style.left=Math.max(8,Math.min(box.left,innerWidth-menu.offsetWidth-8))+'px'
    menu.style.top=(up?box.top-menu.offsetHeight-4:box.bottom+4)+'px'
    menu.focus({preventScroll:true})
    highlight(select.selectedIndex)
  }
  function choose(i){
    if(!owner||!owner.options[i]||owner.options[i].disabled)return
    const select=owner,changed=select.selectedIndex!==i
    select.selectedIndex=i
    close(true)
    if(changed){
      select.dispatchEvent(new Event('input',{bubbles:true}))
      select.dispatchEvent(new Event('change',{bubbles:true}))
      if(!select.isConnected && select.dataset.el)root.querySelector('[data-el="'+CSS.escape(select.dataset.el)+'"]')?.focus({preventScroll:true})
    }
  }
  // Pointer and mouse events both have native picker defaults on desktop engines.
  root.addEventListener('pointerdown',e=>{
    if(e.button!==0||!(e.target instanceof HTMLSelectElement))return
    e.preventDefault()
    if(owner===e.target)close(true);else open(e.target)
  })
  root.addEventListener('mousedown',e=>{if(e.target instanceof HTMLSelectElement)e.preventDefault()})
  root.addEventListener('keydown',e=>{
    if(e.target instanceof HTMLSelectElement&&[' ','Enter','ArrowDown','ArrowUp','F4'].includes(e.key)){
      e.preventDefault();open(e.target)
    }
  })
  menu.addEventListener('pointermove',e=>{if(e.target.parentNode===menu)highlight(Array.prototype.indexOf.call(menu.children,e.target))})
  menu.addEventListener('click',e=>{if(e.target.parentNode===menu)choose(Array.prototype.indexOf.call(menu.children,e.target))})
  menu.addEventListener('keydown',e=>{
    if(e.key==='Tab'){close(true);return}
    e.preventDefault()
    if(e.key==='Escape'){close(true);return}
    if([' ','Enter'].includes(e.key)){choose(active);return}
    if(e.key==='Home')highlight(0)
    else if(e.key==='End')highlight(menu.children.length-1)
    else if(e.key==='ArrowDown')highlight(Math.min(active+1,menu.children.length-1))
    else if(e.key==='ArrowUp')highlight(Math.max(0,active-1))
    else if(e.key.length===1){
      const now=performance.now()
      search=(now-lastKey<600?search:'')+e.key.toLowerCase();lastKey=now
      highlight(Array.from(menu.children).findIndex(item=>item.textContent.toLowerCase().startsWith(search)))
    }
  })
  document.addEventListener('pointerdown',e=>{if(owner&&!menu.contains(e.target)&&e.target!==owner)close()},true)
  document.addEventListener('scroll',e=>{if(owner&&!menu.contains(e.target))close()},true)
  window.addEventListener('resize',()=>close())
}
