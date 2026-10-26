import React from 'react'
import { type WorkspacePage, type PageTreeNode, buildPageTree } from '../lib/api'

interface PageTreeProps {
  pages: WorkspacePage[]
  selectedPageId?: string
  onSelectPage: (page: WorkspacePage) => void
  onAddSubPage: (parentPage: WorkspacePage, e: React.MouseEvent) => void
  onDeletePage: (pageId: string, e: React.MouseEvent) => void
  expandedIds: Set<string>
  onToggleExpand: (pageId: string, e: React.MouseEvent) => void
  showModeBadge?: boolean
}

export function PageTreeView({
  pages,
  selectedPageId,
  onSelectPage,
  onAddSubPage,
  onDeletePage,
  expandedIds,
  onToggleExpand,
  showModeBadge = false,
}: PageTreeProps) {
  const treeRoots = buildPageTree(pages)

  function renderNode(node: PageTreeNode) {
    const { page, children, depth } = node
    const hasChildren = children.length > 0
    const isExpanded = expandedIds.has(page.id)
    const isSelected = selectedPageId === page.id

    return (
      <div key={page.id} className="tree-node-item">
        <div
          className={`tree-row ${isSelected ? 'selected' : ''}`}
          style={{ paddingLeft: `${12 + depth * 18}px` }}
          onClick={() => onSelectPage(page)}
        >
          {/* Expand/Collapse Chevron */}
          <button
            type="button"
            className={`tree-chevron-btn ${hasChildren ? 'has-children' : 'leaf'} ${
              isExpanded ? 'expanded' : ''
            }`}
            onClick={(e) => {
              e.stopPropagation()
              if (hasChildren) {
                onToggleExpand(page.id, e)
              }
            }}
            title={hasChildren ? (isExpanded ? 'Collapse' : 'Expand') : 'No nested pages'}
          >
            {hasChildren ? (isExpanded ? '▾' : '▸') : '•'}
          </button>

          {/* Page Icon */}
          <span className="tree-page-icon">{page.icon || '📄'}</span>

          {/* Page Title */}
          <span className="tree-page-title" title={page.title}>
            {page.title}
          </span>

          {/* Mode Tag if requested */}
          {showModeBadge && (
            <span className="tree-mode-tag">{page.mode}</span>
          )}

          {/* Actions Hover Bar */}
          <div className="tree-row-actions">
            <button
              type="button"
              className="tree-action-btn add-sub"
              onClick={(e) => onAddSubPage(page, e)}
              title="Add sub-page nested under this page"
            >
              +
            </button>
            <button
              type="button"
              className="tree-action-btn delete-btn"
              onClick={(e) => onDeletePage(page.id, e)}
              title="Delete page and its descendants"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Nested Children */}
        {hasChildren && isExpanded && (
          <div className="tree-children-container">
            {children.map((child) => renderNode(child))}
          </div>
        )}
      </div>
    )
  }

  if (treeRoots.length === 0) {
    return (
      <div className="tree-empty-state">
        <p>No pages found in this view.</p>
      </div>
    )
  }

  return <div className="page-tree-view">{treeRoots.map((root) => renderNode(root))}</div>
}
