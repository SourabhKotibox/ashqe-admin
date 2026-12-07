import { useMemo, useState } from "react";
import { Edit2, Trash2, Plus, Loader2, ImageIcon, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  getImageUrl, useGetTVShows, useShotsBanners, useShotsCategories,
  useSaveShotsBanner, useDeleteShotsBanner, useSaveShotsCategory, useDeleteShotsCategory,
} from "@/lib/api-client";

const th = "text-foreground/70 font-semibold text-xs uppercase tracking-wide";

/**
 * Shorts page manager: banners (carousel at the top of the Shorts page in the
 * app) and categories (chips + rails of vertical series).
 */
export default function VerticalShortsPage() {
  const { toast } = useToast();
  const { data: seriesData } = useGetTVShows({ contentType: "webSeries", limit: 100 } as any);
  const series: any[] = (seriesData as any)?.data || [];
  const seriesById = useMemo(() => new Map(series.map((s) => [s._id || s.id, s])), [series]);
  const artOf = (s: any) => s?.bannerImage || s?.posterImage || s?.thumbnail || "";

  const { data: bannersData, isLoading: bannersLoading } = useShotsBanners();
  const { data: catsData, isLoading: catsLoading } = useShotsCategories();
  const banners: any[] = (bannersData as any)?.data || [];
  const categories: any[] = (catsData as any)?.data || [];

  const saveBanner = useSaveShotsBanner();
  const deleteBanner = useDeleteShotsBanner();
  const saveCategory = useSaveShotsCategory();
  const deleteCategory = useDeleteShotsCategory();

  // ----- banner dialog
  const [bannerOpen, setBannerOpen] = useState(false);
  const [bannerForm, setBannerForm] = useState<any>({});
  const openBanner = (b?: any) => {
    setBannerForm(
      b
        ? { id: b.id, seriesId: b.seriesId || "", title: b.title, subtitle: b.subtitle, imageUrl: b.imageUrl, ctaText: b.ctaText, position: b.position, isActive: b.isActive }
        : { seriesId: "", title: "", subtitle: "", imageUrl: "", ctaText: "Watch Now", position: banners.length + 1, isActive: true },
    );
    setBannerOpen(true);
  };
  const submitBanner = async () => {
    if (!bannerForm.seriesId) return toast({ title: "Pick a vertical series", variant: "destructive" });
    const { id, ...data } = bannerForm;
    if (!data.imageUrl) delete data.imageUrl; // server falls back to series artwork
    try {
      await saveBanner.mutateAsync({ id, data });
      setBannerOpen(false);
      toast({ title: id ? "Banner updated" : "Banner added" });
    } catch (e: any) {
      toast({ title: e?.message || "Could not save banner", variant: "destructive" });
    }
  };
  const [delBanner, setDelBanner] = useState<any | null>(null);

  // ----- category dialog
  const [catOpen, setCatOpen] = useState(false);
  const [catForm, setCatForm] = useState<any>({});
  const openCategory = (c?: any) => {
    setCatForm(
      c
        ? { id: c.id, name: c.name, order: c.order, isActive: c.isActive, seriesIds: c.seriesIds || [] }
        : { name: "", order: categories.length + 1, isActive: true, seriesIds: [] },
    );
    setCatOpen(true);
  };
  const toggleSeries = (id: string) =>
    setCatForm((f: any) => ({
      ...f,
      seriesIds: f.seriesIds.includes(id) ? f.seriesIds.filter((x: string) => x !== id) : [...f.seriesIds, id],
    }));
  const submitCategory = async () => {
    if (!catForm.name?.trim()) return toast({ title: "Category name is required", variant: "destructive" });
    const { id, ...data } = catForm;
    try {
      await saveCategory.mutateAsync({ id, data });
      setCatOpen(false);
      toast({ title: id ? "Category updated" : "Category added" });
    } catch (e: any) {
      toast({ title: e?.message || "Could not save category", variant: "destructive" });
    }
  };
  const [delCat, setDelCat] = useState<any | null>(null);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-xl font-bold text-foreground">Shorts Page</h1>
        <p className="text-sm text-muted-foreground">
          Banners and categories shown on the Shorts (vertical series) page of the app.
        </p>
      </div>

      <Tabs defaultValue="banners">
        <TabsList>
          <TabsTrigger value="banners">Banners ({banners.length})</TabsTrigger>
          <TabsTrigger value="categories">Categories ({categories.length})</TabsTrigger>
        </TabsList>

        {/* ---------------- Banners ---------------- */}
        <TabsContent value="banners" className="space-y-4 mt-4">
          <div className="flex justify-end">
            <Button onClick={() => openBanner()} className="bg-primary hover:bg-primary/90 text-white h-10 gap-2 rounded-lg px-5 font-semibold text-sm">
              <Plus className="h-4 w-4" /> New Banner
            </Button>
          </div>
          {bannersLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
          ) : (
            <div className="rounded-xl border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="border-border bg-card hover:bg-card">
                    <TableHead className={`${th} w-12`}>#</TableHead>
                    <TableHead className={th}>Banner</TableHead>
                    <TableHead className={th}>Series</TableHead>
                    <TableHead className={th}>Active</TableHead>
                    <TableHead className={th}>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {banners.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-foreground/65 py-14">
                        No banners yet. Click New Banner to add one.
                      </TableCell>
                    </TableRow>
                  ) : banners.map((b) => (
                    <TableRow key={b.id} className="border-border">
                      <TableCell className="text-muted-foreground"><GripVertical className="h-4 w-4 inline mr-1 opacity-40" />{b.position}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {b.imageUrl ? (
                            <img src={getImageUrl(b.imageUrl)} alt="" className="h-14 w-24 rounded-md object-cover border border-border" />
                          ) : (
                            <div className="h-14 w-24 rounded-md bg-muted flex items-center justify-center"><ImageIcon className="h-5 w-5 text-muted-foreground" /></div>
                          )}
                          <div>
                            <div className="font-medium text-foreground">{b.title}</div>
                            <div className="text-xs text-muted-foreground line-clamp-1 max-w-xs">{b.subtitle}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{b.series?.title || <span className="text-destructive">Series missing</span>}</TableCell>
                      <TableCell>
                        <Switch checked={b.isActive} onCheckedChange={(v) => saveBanner.mutate({ id: b.id, data: { isActive: v } })} />
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-2">
                          <Button size="icon" variant="ghost" onClick={() => openBanner(b)}><Edit2 className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDelBanner(b)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* ---------------- Categories ---------------- */}
        <TabsContent value="categories" className="space-y-4 mt-4">
          <div className="flex justify-end">
            <Button onClick={() => openCategory()} className="bg-primary hover:bg-primary/90 text-white h-10 gap-2 rounded-lg px-5 font-semibold text-sm">
              <Plus className="h-4 w-4" /> New Category
            </Button>
          </div>
          {catsLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
          ) : (
            <div className="rounded-xl border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="border-border bg-card hover:bg-card">
                    <TableHead className={`${th} w-16`}>Order</TableHead>
                    <TableHead className={th}>Category</TableHead>
                    <TableHead className={th}>Series</TableHead>
                    <TableHead className={th}>Active</TableHead>
                    <TableHead className={th}>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categories.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-foreground/65 py-14">
                        No categories yet. Click New Category, then pick the series that belong to it.
                      </TableCell>
                    </TableRow>
                  ) : categories.map((c) => (
                    <TableRow key={c.id} className="border-border">
                      <TableCell>{c.order}</TableCell>
                      <TableCell className="font-medium text-foreground">{c.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {c.seriesCount} series
                        {c.seriesIds.length > 0 && (
                          <span className="ml-2 text-xs">
                            ({c.seriesIds.slice(0, 3).map((id: string) => (seriesById.get(id) as any)?.title).filter(Boolean).join(", ")}
                            {c.seriesIds.length > 3 ? "…" : ""})
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Switch checked={c.isActive} onCheckedChange={(v) => saveCategory.mutate({ id: c.id, data: { isActive: v } })} />
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-2">
                          <Button size="icon" variant="ghost" onClick={() => openCategory(c)}><Edit2 className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" className="text-destructive" onClick={() => setDelCat(c)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Banner dialog */}
      <Dialog open={bannerOpen} onOpenChange={setBannerOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{bannerForm.id ? "Edit Banner" : "New Banner"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Vertical series</Label>
              <Select value={bannerForm.seriesId} onValueChange={(v) => {
                const s: any = seriesById.get(v);
                setBannerForm((f: any) => ({ ...f, seriesId: v, title: f.title || s?.title || "" }));
              }}>
                <SelectTrigger><SelectValue placeholder="Select a series" /></SelectTrigger>
                <SelectContent>
                  {series.map((s) => (
                    <SelectItem key={s._id || s.id} value={s._id || s.id}>{s.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input value={bannerForm.title || ""} onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })} placeholder="Defaults to the series title" />
            </div>
            <div className="space-y-1.5">
              <Label>Subtitle</Label>
              <Input value={bannerForm.subtitle || ""} onChange={(e) => setBannerForm({ ...bannerForm, subtitle: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Image URL (optional)</Label>
              <Input value={bannerForm.imageUrl || ""} onChange={(e) => setBannerForm({ ...bannerForm, imageUrl: e.target.value })} placeholder="Leave blank to use the series banner / poster" />
              {(bannerForm.imageUrl || artOf(seriesById.get(bannerForm.seriesId))) && (
                <img src={getImageUrl(bannerForm.imageUrl || artOf(seriesById.get(bannerForm.seriesId)))} alt="" className="h-28 rounded-md object-cover border border-border" />
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Button text</Label>
                <Input value={bannerForm.ctaText || ""} onChange={(e) => setBannerForm({ ...bannerForm, ctaText: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Order</Label>
                <Input type="number" value={bannerForm.position ?? 0} onChange={(e) => setBannerForm({ ...bannerForm, position: Number(e.target.value) })} />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={!!bannerForm.isActive} onCheckedChange={(v) => setBannerForm({ ...bannerForm, isActive: v })} />
              <Label>Active</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBannerOpen(false)}>Cancel</Button>
            <Button onClick={submitBanner} disabled={saveBanner.isPending} className="bg-primary text-white">
              {saveBanner.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Category dialog */}
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{catForm.id ? "Edit Category" : "New Category"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5 col-span-2">
                <Label>Name</Label>
                <Input value={catForm.name || ""} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="e.g. Romance" />
              </div>
              <div className="space-y-1.5">
                <Label>Order</Label>
                <Input type="number" value={catForm.order ?? 0} onChange={(e) => setCatForm({ ...catForm, order: Number(e.target.value) })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Series in this category</Label>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                {series.length === 0 && <p className="p-3 text-sm text-muted-foreground">No vertical series yet.</p>}
                {series.map((s) => {
                  const id = s._id || s.id;
                  return (
                    <label key={id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40">
                      <Checkbox checked={catForm.seriesIds?.includes(id)} onCheckedChange={() => toggleSeries(id)} />
                      <span className="text-sm text-foreground">{s.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={!!catForm.isActive} onCheckedChange={(v) => setCatForm({ ...catForm, isActive: v })} />
              <Label>Active</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCatOpen(false)}>Cancel</Button>
            <Button onClick={submitCategory} disabled={saveCategory.isPending} className="bg-primary text-white">
              {saveCategory.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!delBanner} onOpenChange={(o) => !o && setDelBanner(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete banner?</AlertDialogTitle>
            <AlertDialogDescription>"{delBanner?.title}" will be removed from the Shorts page. The series itself is not deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { await deleteBanner.mutateAsync(delBanner.id); setDelBanner(null); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!delCat} onOpenChange={(o) => !o && setDelCat(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete category?</AlertDialogTitle>
            <AlertDialogDescription>"{delCat?.name}" will be removed. Series stay, they just leave this category.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { await deleteCategory.mutateAsync(delCat.id); setDelCat(null); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
