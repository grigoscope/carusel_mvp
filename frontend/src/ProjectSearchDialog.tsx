import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import { filterAndSortProjects, projectDisplayName, type LocalProject, type ProjectSort } from "./projectStore";

interface Props {
  open: boolean;
  projects: LocalProject[];
  search: string;
  favoriteOnly: boolean;
  sort: ProjectSort;
  onSearch: (value:string)=>void;
  onFavoriteOnly: (value:boolean)=>void;
  onSort: (value:ProjectSort)=>void;
  onOpen: (project:LocalProject)=>void;
  onToggleFavorite: (project:LocalProject)=>void;
  onClose: ()=>void;
}

/** Isolated overlay: filtering never changes the dashboard's project collection. */
export function ProjectSearchDialog({
  open, projects, search, favoriteOnly, sort, onSearch,
  onFavoriteOnly, onSort, onOpen, onToggleFavorite, onClose
}:Props) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  const inputRef=useRef<HTMLInputElement>(null);
  const results=filterAndSortProjects(projects, search, favoriteOnly, sort);

  useEffect(()=>{
    const node=dialogRef.current;
    if (!node) return;
    if(open && !node.open){
      node.showModal();
      inputRef.current?.focus();
    } else if(!open && node.open)node.close();
    // No effect cleanup: React StrictMode must not close the real dialog.
  },[open]);

  return <dialog ref={dialogRef} className="project-search-dialog"
    aria-labelledby="project-search-dialog-title" onClose={onClose}
    onClick={event=>{if(event.target===dialogRef.current)onClose();}}>
    <div className="project-search-modal">
      <header className="project-search-modal-header">
        <div>
          <span className="project-search-eyebrow">БИБЛИОТЕКА SWIPELAB</span>
          <h2 id="project-search-dialog-title">Поиск проектов</h2>
        </div>
        <button type="button" className="project-search-modal-close"
          onClick={onClose} title="Закрыть поиск" aria-label="Закрыть поиск">
          <Icon name="close" size={20}/>
        </button>
      </header>
      <label className="project-search-field-label" htmlFor="project-search-modal-input">Название проекта</label>
      <div className="project-search-modal-input">
        <Icon name="search" size={19}/>
        <input id="project-search-modal-input" ref={inputRef} type="search"
          autoComplete="off" value={search} onChange={event=>onSearch(event.target.value)}
          placeholder="Введи название карусели…" />
        {search && <button type="button" onClick={()=>{onSearch("");inputRef.current?.focus();}}
          title="Очистить поиск" aria-label="Очистить поиск"><Icon name="close" size={16}/></button>}
      </div>
      <div className="project-search-modal-filters">
        <label className="project-search-favorites">
          <input type="checkbox" checked={favoriteOnly}
            onChange={event=>onFavoriteOnly(event.target.checked)}/>
          <Icon name="star" size={16} filled={favoriteOnly}/>
          Только избранное
        </label>
        <label className="project-search-sort">
          <span>Сортировка</span>
          <select value={sort} onChange={event=>onSort(event.target.value as ProjectSort)}>
            <option value="updated">Недавно изменённые</option>
            <option value="created">Недавно созданные</option>
            <option value="name">По названию</option>
          </select>
        </label>
      </div>
      <section className="project-search-results" aria-label="Найденные проекты">
        <div className="project-search-results-heading" role="status" aria-live="polite">
          Найдено: {results.length}
        </div>
        {results.length ? (
          <ul className="project-search-results-list">
            {results.map(project=><li key={project.id} className="project-search-result">
              <button type="button" className="project-search-result-open"
                onClick={()=>onOpen(project)}>
                <span className="project-search-result-mark" aria-hidden="true">
                  <Icon name="files" size={19}/>
                </span>
                <span className="project-search-result-text">
                  <strong>{projectDisplayName(project)}</strong>
                  <small>Изменён {new Date(project.updatedAt).toLocaleDateString("ru-RU")} · {project.draft.slides.length || project.draft.ideaSlides.length} слайдов</small>
                </span>
                <Icon name="chevron-right" size={18}/>
              </button>
              <button type="button" className="project-search-result-star"
                aria-pressed={!!project.draft.favorite}
                aria-label={(project.draft.favorite?"Убрать из избранного: ":"В избранное: ")+projectDisplayName(project)}
                title={project.draft.favorite?"Убрать из избранного":"Добавить в избранное"}
                onClick={()=>onToggleFavorite(project)}>
                <Icon name="star" size={19} filled={!!project.draft.favorite}/>
              </button>
            </li>)}
          </ul>
        ):(
          <div className="project-search-no-results">
            <Icon name="search" size={27}/>
            <strong>Ничего не найдено</strong>
            <p>Попробуй другое название или отключи фильтр избранного.</p>
            <button type="button" onClick={()=>{onSearch("");onFavoriteOnly(false);inputRef.current?.focus();}}>
              Сбросить фильтры
            </button>
          </div>
        )}
      </section>
    </div>
  </dialog>;
}
