import { useState, useEffect } from 'react';
import {
  Plus, Trash2, Edit2, GripVertical, Check, Globe, EyeOff, LayoutGrid, List, Film, Layers, MonitorPlay, Save, X
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  useGetSections,
  useCreateSection,
  useUpdateSection,
  useDeleteSection,
  useReorderSections,
  useGetMovies,
  useGetTVShows,
  useGetHomeTabsConfig,
  useUpdateHomeTabsConfig,
  useShotsCategories,
} from '@/lib/api-client';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SortableSectionProps {
  section: any;
  onToggle: (section: any) => void;
  onEdit: (section: any) => void;
  onDelete: (section: any) => void;
}

const SortableSection = ({ section, onToggle, onEdit, onDelete }: SortableSectionProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: section.id || section._id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 999 : 'auto',
  };

  const getLayoutIcon = (layout: string) => {
    switch (layout) {
      case 'horizontal': return <List className="w-4 h-4" />;
      case 'vertical': return <Layers className="w-4 h-4" />;
      case 'grid-2': return <LayoutGrid className="w-4 h-4" />;
      case 'grid-3': return <LayoutGrid className="w-4 h-4" />;
      case 'reels': return <Film className="w-4 h-4" />;
      default: return <List className="w-4 h-4" />;
    }
  };

  return (
    <div ref={setNodeRef} style={style} className="relative mb-3">
      <div className={`flex items-center justify-between p-4 rounded-xl border transition-colors ${section.isActive ? 'bg-card border-border' : 'bg-card/50 border-border/50 opacity-75'}`}>
        <div className="flex items-center gap-4 flex-1">
          <div
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground p-1"
          >
            <GripVertical className="h-5 w-5" />
          </div>
          
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-foreground">{section.title}</p>
              {!section.isActive && (
                <Badge variant="outline" className="text-[10px] py-0 border-border text-muted-foreground">Hidden</Badge>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1 bg-muted px-2 py-0.5 rounded-md">
                {getLayoutIcon(section.layout)} {section.layout}
              </span>
              <span>Limit: {section.limit}</span>
              <span className="capitalize">Type: {section.itemType}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Switch
            checked={section.isActive}
            onCheckedChange={() => onToggle(section)}
            className="data-[state=checked]:bg-primary"
          />
          <div className="h-6 w-px bg-border mx-1"></div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => onEdit(section)}
          >
            <Edit2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg text-red-400 hover:bg-red-500/15"
            onClick={() => onDelete(section)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default function HomeSections() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('movie');
  
  const { data: sectionsData, isLoading } = useGetSections({ contentType: activeTab });
  const createMutation = useCreateSection();
  const updateMutation = useUpdateSection();
  const deleteMutation = useDeleteSection();
  const reorderMutation = useReorderSections();

  const { data: moviesRes } = useGetMovies({ limit: 500 });
  const { data: shotsCats } = useShotsCategories();
  const { data: tvShowsRes } = useGetTVShows({ limit: 500, contentType: activeTab === 'verticalseries' ? 'webSeries' : undefined });

  const { data: tabsConfigRes } = useGetHomeTabsConfig();
  const updateTabsMutation = useUpdateHomeTabsConfig();

  const [localSections, setLocalSections] = useState<any[]>([]);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [isEditingTabName, setIsEditingTabName] = useState(false);
  const [tabNameInput, setTabNameInput] = useState('');

  const tabsConfig = (() => {
    const raw = tabsConfigRes?.data || [
      { id: 'movie', name: 'Movies' },
      { id: 'webseries', name: 'Web Series' },
      { id: 'verticalseries', name: 'Shorts' },
    ];
    if (!raw.some((t: any) => t.id === 'verticalseries')) {
      return [...raw, { id: 'verticalseries', name: 'Shorts' }];
    }
    return raw;
  })();
  const activeTabName = tabsConfig.find((t: any) => t.id === activeTab)?.name || 'Movies';

  const handleSaveTabName = () => {
    if (!tabNameInput.trim()) return;
    const newTabs = tabsConfig.map((t: any) => t.id === activeTab ? { ...t, name: tabNameInput } : t);
    updateTabsMutation.mutate(newTabs, {
      onSuccess: () => {
        setIsEditingTabName(false);
        toast({ title: 'Tab name updated' });
      }
    });
  };

  useEffect(() => {
    if (sectionsData?.data) {
      setLocalSections(sectionsData.data);
    }
  }, [sectionsData?.data]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<any>(null);
  const [formData, setFormData] = useState({
    key: '',
    title: '',
    category: '',
    layout: 'horizontal',
    itemType: 'poster',
    limit: 10,
    isActive: true,
    showViewAll: true,
    filterKey: 'none',
    filterValue: '',
    sortKey: 'views',
    sortDir: -1,
    contentSelection: 'dynamic',
  });

  const [confirmDelete, setConfirmDelete] = useState<any>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (!over) return;
    if (active.id !== over.id) {
      const oldIndex = localSections.findIndex((s) => (s.id || s._id) === active.id);
      const newIndex = localSections.findIndex((s) => (s.id || s._id) === over.id);
      
      const newOrder = arrayMove(localSections, oldIndex, newIndex);
      setLocalSections(newOrder);

      const updates = newOrder.map((s, index) => ({
        id: s.id || s._id,
        position: index,
      }));

      reorderMutation.mutate(updates, {
        onSuccess: () => toast({ title: 'Sections reordered' })
      });
    }
  };

  const handleToggle = (section: any) => {
    const id = section.id || section._id;
    const newStatus = !section.isActive;
    updateMutation.mutate({ id, data: { isActive: newStatus } }, {
      onSuccess: () => toast({ title: newStatus ? 'Section enabled' : 'Section hidden' })
    });
  };

  const openAdd = () => {
    setEditingSection(null);
    setSelectedItems([]);
    setFormData({
      key: `section-${Date.now()}`,
      title: '',
      category: '',
      layout: 'horizontal',
      itemType: 'poster',
      limit: 10,
      isActive: true,
      showViewAll: true,
      filterKey: 'trending',
      filterValue: 'true',
      sortKey: 'views',
      sortDir: -1,
      contentSelection: 'dynamic'
    });
    setModalOpen(true);
  };

  const openEdit = (section: any) => {
    setEditingSection(section);
    let fKey = 'none';
    let fVal = '';
    let selected: string[] = section.manualContentIds || [];

    if (section.filter && Object.keys(section.filter).length > 0) {
      if (section.filter._id && section.filter._id.$in) {
        if (selected.length === 0) selected = section.filter._id.$in;
      } else {
        fKey = Object.keys(section.filter)[0];
        fVal = section.filter[fKey]?.toString() || 'true';
      }
    }
    
    setSelectedItems(selected);
    
    let sKey = 'views';
    let sDir = -1;
    if (section.sortBy && Object.keys(section.sortBy).length > 0) {
      sKey = Object.keys(section.sortBy)[0];
      sDir = section.sortBy[sKey] || -1;
    }

    setFormData({
      key: section.key,
      title: section.title,
      category: section.category || section.title,
      layout: section.layout || 'horizontal',
      itemType: section.itemType || 'poster',
      limit: section.limit || 10,
      isActive: section.isActive ?? true,
      showViewAll: section.showViewAll ?? true,
      filterKey: fKey,
      filterValue: fVal,
      sortKey: sKey,
      sortDir: sDir,
      contentSelection: section.contentSelection || (selected.length > 0 ? 'manual' : 'dynamic'),
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!formData.title.trim()) return toast({ title: 'Title is required', variant: 'destructive' });

    const payload: any = {
      key: formData.key || `section-${Date.now()}`,
      title: formData.title,
      category: formData.category || formData.title,
      contentType: activeTab,
      layout: formData.layout,
      itemType: formData.itemType,
      limit: Number(formData.limit) || 10,
      isActive: formData.isActive,
      showViewAll: formData.showViewAll,
      contentSelection: formData.contentSelection,
      manualContentIds: selectedItems,
    };

    if (formData.filterKey && formData.filterKey !== 'none' && formData.filterKey !== 'specific') {
      let val: any = formData.filterValue;
      if (val === 'true') val = true;
      if (val === 'false') val = false;
      payload.filter = { [formData.filterKey]: val };
    } else {
      payload.filter = {};
    }

    if (formData.sortKey) {
      payload.sortBy = { [formData.sortKey]: Number(formData.sortDir) };
    } else {
      payload.sortBy = { views: -1 };
    }

    if (editingSection) {
      const id = editingSection.id || editingSection._id;
      updateMutation.mutate({ id, data: payload }, {
        onSuccess: () => {
          setModalOpen(false);
          toast({ title: 'Section updated successfully' });
        }
      });
    } else {
      payload.position = localSections.length;
      createMutation.mutate(payload, {
        onSuccess: () => {
          setModalOpen(false);
          toast({ title: 'Section created successfully' });
        }
      });
    }
  };

  const handleDelete = () => {
    if (!confirmDelete) return;
    const id = confirmDelete.id || confirmDelete._id;
    deleteMutation.mutate(id, {
      onSuccess: () => {
        setConfirmDelete(null);
        toast({ title: 'Section deleted' });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">Home Layout Builder</h1>
          <p className="text-sm text-muted-foreground mt-1">Design and manage the dynamic sections of your mobile app's home screen.</p>
        </div>
        <Button onClick={openAdd} className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold rounded-xl shadow-lg shadow-primary/20">
          <Plus className="h-4 w-4 mr-2" /> Add Section
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 bg-muted/80 dark:bg-zinc-900/50 p-2 rounded-xl border border-border dark:border-white/5">
        <div className="flex gap-2 p-1 bg-background dark:bg-zinc-950 rounded-lg shadow-sm">
          {tabsConfig.map((tab: any) => (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); setIsEditingTabName(false); }}
              className={`flex items-center gap-2 px-5 py-2 rounded-md text-sm font-bold transition-all ${
                activeTab === tab.id 
                  ? 'bg-primary text-primary-foreground dark:text-white shadow-sm' 
                  : 'hover:bg-muted text-muted-foreground'
              }`}
            >
              <Film className="w-4 h-4" /> {tab.name}
            </button>
          ))}
        </div>
        
        <div className="flex items-center gap-2 px-2">
          {isEditingTabName ? (
            <div className="flex items-center gap-2">
              <Input
                value={tabNameInput}
                onChange={(e) => setTabNameInput(e.target.value)}
                className="h-8 w-48 text-sm"
                placeholder="Enter tab name..."
                autoFocus
                onKeyDown={(e) => e.key === 'Enter' && handleSaveTabName()}
              />
              <Button size="sm" onClick={handleSaveTabName} disabled={updateTabsMutation.isPending} className="h-8">Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setIsEditingTabName(false)} className="h-8">Cancel</Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => { setTabNameInput(activeTabName); setIsEditingTabName(true); }} className="h-8 text-xs h-8">
              <Edit2 className="w-3 h-3 mr-2" /> Rename "{activeTabName}"
            </Button>
          )}
        </div>
      </div>

      <div className="bg-card border-border rounded-xl p-4">
        {isLoading ? (
          <div className="text-center py-10 text-foreground/65">Loading layout...</div>
        ) : localSections.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed border-border dark:border-zinc-800 rounded-xl">
            <LayoutGrid className="w-8 h-8 text-muted-foreground opacity-60 mx-auto mb-3" />
            <p className="text-foreground font-semibold mb-1">No sections configured</p>
            <p className="text-sm text-muted-foreground">The app will use fallback sections until you create some here.</p>
            <Button onClick={openAdd} variant="outline" className="mt-4 bg-transparent border-border dark:border-zinc-700 hover:bg-muted dark:hover:bg-white/5">
              Create First Section
            </Button>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={localSections.map(s => s.id || s._id)} strategy={verticalListSortingStrategy}>
              {localSections.map((section) => (
                <SortableSection
                  key={section.id || section._id}
                  section={section}
                  onToggle={handleToggle}
                  onEdit={openEdit}
                  onDelete={setConfirmDelete}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="bg-card border-border text-foreground sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingSection ? 'Edit Section' : 'Create Section'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4 max-h-[70vh] overflow-y-auto pr-2">
            <div className="grid gap-2">
              <Label>Section Title <span className="text-red-500">*</span></Label>
              <Input
                placeholder="e.g. Trending Now"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="bg-muted border-border"
              />
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Layout Style</Label>
                <Select value={formData.layout} onValueChange={(v) => setFormData({ ...formData, layout: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue placeholder="Select layout" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="horizontal">Horizontal Scroll</SelectItem>
                    <SelectItem value="vertical">Vertical List</SelectItem>
                    <SelectItem value="grid-2">Grid (2 Columns)</SelectItem>
                    <SelectItem value="grid-3">Grid (3 Columns)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Item Style</Label>
                <Select value={formData.itemType} onValueChange={(v) => setFormData({ ...formData, itemType: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue placeholder="Select item type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="poster">Poster (Tall)</SelectItem>
                    <SelectItem value="thumbnail">Thumbnail (Wide)</SelectItem>
                    <SelectItem value="card">Card (With Details)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Item Limit</Label>
                <Input
                  type="number"
                  min="1"
                  max="50"
                  value={formData.limit}
                  onChange={(e) => setFormData({ ...formData, limit: parseInt(e.target.value) || 10 })}
                  className="bg-muted border-border"
                />
              </div>
              <div className="flex items-center gap-3 pt-8">
                <Switch
                  checked={formData.showViewAll}
                  onCheckedChange={(checked) => setFormData({ ...formData, showViewAll: checked })}
                />
                <Label className="text-sm font-normal">Show "View All" Button</Label>
              </div>
            </div>

              <div className="bg-muted/50 dark:bg-black/20 p-4 rounded-xl border border-border dark:border-white/5 space-y-4 mt-2">
                <div className="grid gap-2">
                  <Label className="text-xs">Content Selection Mode</Label>
                <Select value={formData.contentSelection} onValueChange={(v) => setFormData({ ...formData, contentSelection: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue placeholder="Select mode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dynamic">Dynamic (Auto-populate via Filters)</SelectItem>
                    <SelectItem value="manual">Manual (Only hand-picked items)</SelectItem>
                    <SelectItem value="mixed">Mixed (Filters + Hand-picked items)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {formData.contentSelection !== 'manual' && (
                <>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mt-4 mb-2">Dynamic Data Source</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="grid gap-2">
                      <Label className="text-xs">Filter By (Field)</Label>
                      <Select value={formData.filterKey} onValueChange={(v) => setFormData({ ...formData, filterKey: v })}>
                        <SelectTrigger className="bg-muted border-border">
                          <SelectValue placeholder="No filter" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No Filter (All content)</SelectItem>
                          <SelectItem value="trending">Trending Status</SelectItem>
                          <SelectItem value="featured">Featured Status</SelectItem>
                          <SelectItem value="isNewContent">New Release</SelectItem>
                          <SelectItem value="genres">Genre Match</SelectItem>
                          <SelectItem value="mediaType">Media Type (Movie/Series)</SelectItem>
                          {activeTab === 'verticalseries' && <SelectItem value="categories">Shorts Category</SelectItem>}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <Label className="text-xs">Filter Value</Label>
                      {formData.filterKey === 'categories' ? (
                        <Select value={formData.filterValue} onValueChange={(v) => setFormData({ ...formData, filterValue: v })}>
                          <SelectTrigger className="bg-muted border-border">
                            <SelectValue placeholder="Pick a Shorts category" />
                          </SelectTrigger>
                          <SelectContent>
                            {(((shotsCats as any)?.data || []) as any[]).map((c: any) => (
                              <SelectItem key={c._id} value={c._id}>{c.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          placeholder="e.g. true, false, or Action"
                          value={formData.filterValue}
                          onChange={(e) => setFormData({ ...formData, filterValue: e.target.value })}
                          className="bg-muted border-border"
                          disabled={formData.filterKey === 'none'}
                        />
                      )}
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-4 mt-2">
                <div className="grid gap-2">
                  <Label className="text-xs">Sort By</Label>
                  <Select value={formData.sortKey} onValueChange={(v) => setFormData({ ...formData, sortKey: v })}>
                    <SelectTrigger className="bg-muted border-border">
                      <SelectValue placeholder="Sort field" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="createdAt">Date Added</SelectItem>
                      <SelectItem value="views">Total Views</SelectItem>
                      <SelectItem value="rating">Rating</SelectItem>
                      <SelectItem value="title">Alphabetical</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label className="text-xs">Sort Direction</Label>
                  <Select value={formData.sortDir.toString()} onValueChange={(v) => setFormData({ ...formData, sortDir: parseInt(v) })}>
                    <SelectTrigger className="bg-muted border-border">
                      <SelectValue placeholder="Direction" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="-1">Descending (Highest/Newest first)</SelectItem>
                      <SelectItem value="1">Ascending (Lowest/Oldest first)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {(formData.contentSelection === 'manual' || formData.contentSelection === 'mixed') && (
                <div className="col-span-2 space-y-3 pt-4 border-t border-border mt-2">
                  <Label className="text-xs">Select Specific Items ({selectedItems.length} selected)</Label>
                  
                  <Select onValueChange={(v) => {
                    if (v && !selectedItems.includes(v)) setSelectedItems([...selectedItems, v]);
                  }}>
                    <SelectTrigger className="bg-muted border-border">
                      <SelectValue placeholder="Click to add a title..." />
                    </SelectTrigger>
                    <SelectContent>
                      {[...(moviesRes?.data || []).map((m: any) => ({ ...m, _type: 'Movie' })), ...(tvShowsRes?.data || []).map((s: any) => ({ ...s, _type: activeTab === 'verticalseries' ? 'Vertical Series' : 'Web Series' }))].map((item: any) => (
                        <SelectItem key={item._id} value={item._id}>
                          {item.title} <span className="text-[10px] text-muted-foreground ml-2 uppercase">({item._type})</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {selectedItems.length > 0 && (
                    <div className="flex flex-col gap-2 mt-3 bg-muted/30 dark:bg-black/20 border border-border dark:border-white/5 p-2 rounded-md max-h-48 overflow-y-auto">
                      {selectedItems.map(id => {
                        const allItems = [...(moviesRes?.data || []).map((m: any) => ({ ...m, _type: 'Movie' })), ...(tvShowsRes?.data || []).map((s: any) => ({ ...s, _type: activeTab === 'verticalseries' ? 'Vertical Series' : 'Web Series' }))];
                        const matchedItem = allItems?.find((i: any) => i._id === id);
                        return (
                          <div key={id} className="flex items-center justify-between bg-muted/50 px-3 py-2 rounded-md text-sm border border-border/50">
                            <span className="truncate pr-4">
                              {matchedItem ? matchedItem.title : 'Unknown Title'}
                              {matchedItem && <span className="text-[10px] text-muted-foreground ml-2 uppercase">({matchedItem._type})</span>}
                            </span>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-6 w-6 rounded-md hover:bg-red-500/20 hover:text-red-500 text-white/75"
                              onClick={() => setSelectedItems(selectedItems.filter(i => i !== id))}
                            >
                              <X className="h-3 w-3" />
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)} className="border-border">
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={createMutation.isPending || updateMutation.isPending} className="bg-primary hover:bg-primary/90 text-white font-bold">
              <Save className="w-4 h-4 mr-2" /> {editingSection ? 'Update Section' : 'Create Section'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={!!confirmDelete} onOpenChange={() => setConfirmDelete(null)}>
        <DialogContent className="bg-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Section</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-muted-foreground text-sm">
              Are you sure you want to delete <span className="font-bold text-foreground">{confirmDelete?.title}</span>? This will instantly remove the row from the mobile app.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)} className="bg-transparent border-border">Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
