package com.haseeb.uassetgui;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.DisplayMetrics;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/**
 * HASEEB UASSETGUI - Android port of the UAssetGUI / Sace workflow.
 *   - the main table stays EMPTY until you pick something
 *   - the menu (hamburger) opens the DATA tree you explore with +/-
 *   - tapping a node there shows its data in the main table (ready to edit)
 */
public class MainActivity extends Activity {

    static final int REQ_OPEN_BOTH = 4, REQ_OPEN_MORE = 5, REQ_SAVE_AS = 6, REQ_PERM = 9;

    static byte[] uassetBytes = null;
    static byte[] uexpBytes = null;
    private byte[] combined = null;
    private int uassetSize = 0;
    static UEParser parsed = null;
    private String fileName = null;
    private Uri pendingUasset = null, pendingUexp = null;

    // main table
    private ListView list;
    private final List<Row> rows = new ArrayList<Row>();
    private RowAdapter adapter;

    // tree panel
    private Dialog treeDialog;
    private ListView treeList;
    private final List<Row> treeRows = new ArrayList<Row>();
    private RowAdapter treeAdapter;
    private final HashSet<String> treeExpanded = new HashSet<String>();
    private int treeScrollPos = 0, treeScrollTop = 0;
    private String treeQuery = null;
    private TextView nmBtn;
    private EditText nmSearch;
    private String nmFilter = "";

    // selection
    private UEParser.Prop selProp = null;
    private UEParser.Exp selExp = null;
    private String mode = "data";  // data | names | search

    // editor
    private View editRow;
    private TextView tvEditName;
    private EditText etEditValue;
    private UEParser.Prop currentEdit = null;

    static class Edit { int off; byte[] oldB, newB; UEParser.Prop prop;
                        byte[] oldFull, newFull; int oldSize, newSize; }
    private final ArrayDeque<Edit> undoStack = new ArrayDeque<Edit>();
    private final ArrayDeque<Edit> redoStack = new ArrayDeque<Edit>();

    static class Row {
        String ind = "", icon = "";
        int iconColor = 0xFFAAAAAA;
        CharSequence name, type, variant, value;
        String id; boolean expandable; UEParser.Prop prop; int expIndex = -1; boolean namemapRow; int depth = 0;
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try { start(); } catch (Throwable t) { showFatal(t); }
    }

    /** Show the real reason instead of a silent crash. */
    private void showFatal(Throwable t) {
        try {
            java.io.StringWriter sw = new java.io.StringWriter();
            t.printStackTrace(new java.io.PrintWriter(sw));
            new AlertDialog.Builder(this)
                .setTitle("HASEEB UASSETGUI - error")
                .setMessage(sw.toString())
                .setPositiveButton("OK", null)
                .show();
        } catch (Throwable t2) { }
    }

    private void start() {
        setContentView(R.layout.activity_main);
        list = (ListView) findViewById(R.id.list);
        editRow = findViewById(R.id.editRow);
        nmSearch = (EditText) findViewById(R.id.nmSearch);
        nmSearch.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b2, int c) { }
            public void onTextChanged(CharSequence s, int a, int b2, int c) { nmFilter = s.toString().trim(); rebuild(); }
            public void afterTextChanged(android.text.Editable s) { }
        });
        tvEditName = (TextView) findViewById(R.id.tvEditName);
        etEditValue = (EditText) findViewById(R.id.etEditValue);

        findViewById(R.id.btnMenu).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { showTree(); }
        });
        findViewById(R.id.btnUndo).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { undo(); }
        });
        findViewById(R.id.btnRedo).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { redo(); }
        });
        findViewById(R.id.btnSet).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (currentEdit != null) applyEdit(currentEdit, etEditValue.getText().toString());
            }
        });
        findViewById(R.id.btnCancel).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { hideEditor(); }
        });
        findViewById(R.id.btnOpenSave).setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (combined == null) openBoth(); else saveToFolder();
            }
        });

        adapter = new RowAdapter(rows);
        list.setAdapter(adapter);
        list.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            public void onItemClick(AdapterView<?> p, View v, int i, long id) {
                Row r = rows.get(i);
                if (r.expandable) {
                    if (treeExpanded.contains(r.id)) treeExpanded.remove(r.id); else treeExpanded.add(r.id);
                    rebuild();
                } else if (r.expIndex >= 0) {
                    selExp = parsed.exports.get(r.expIndex); selProp = null;
                    rebuild();
                }
            }
        });

        ensurePermissions();
        rebuild();   // empty main table
    }

    // ------------------------------------------------------------- tree panel

    private void showTree() {
        if (parsed == null) { toast("No file loaded"); return; }
        buildTreeRows();
        treeDialog = new Dialog(this);
        treeDialog.setTitle("Data");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFF000000);

        final EditText search = new EditText(this);
        search.setHint("Search in this file...");
        search.setSingleLine(true);
        search.setTextColor(0xFFFFFFFF);
        search.setHintTextColor(0xFF8A8A8A);
        search.setBackgroundResource(R.drawable.searchbg);
        int smd = (int) (getResources().getDisplayMetrics().density);
        search.setPadding(13 * smd, 9 * smd, 13 * smd, 9 * smd);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.setMargins(10 * smd, 7 * smd, 10 * smd, 5 * smd);
        search.setLayoutParams(slp);
        if (treeQuery != null) search.setText(treeQuery);
        search.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b2, int c) { }
            public void onTextChanged(CharSequence s, int a, int b2, int c) {
                treeQuery = s.toString().trim();
                buildTreeRows();
                treeAdapter.notifyDataSetChanged();
            }
            public void afterTextChanged(android.text.Editable s) { }
        });
        root.addView(search);

        LinearLayout ctl = new LinearLayout(this);
        ctl.setOrientation(LinearLayout.HORIZONTAL);
        ctl.setGravity(android.view.Gravity.CENTER_VERTICAL);
        int icSz = (int) (15 * getResources().getDisplayMetrics().density);
        ImageView ip = new ImageView(this);
        ip.setImageResource(R.drawable.ic_plus);
        LinearLayout.LayoutParams lp1 = new LinearLayout.LayoutParams(icSz, icSz);
        lp1.setMargins(26, 0, 6, 0);
        ip.setLayoutParams(lp1);
        TextView expBtn = new TextView(this);
        expBtn.setText("Expand All");
        expBtn.setTextColor(0xFFFFFFFF);
        expBtn.setPadding(0, 18, 30, 18);
        expBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { expandTree(true); buildTreeRows(); treeAdapter.notifyDataSetChanged(); }
        });
        ImageView im = new ImageView(this);
        im.setImageResource(R.drawable.ic_minus);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(icSz, icSz);
        lp2.setMargins(10, 0, 6, 0);
        im.setLayoutParams(lp2);
        TextView colBtn = new TextView(this);
        colBtn.setText("Collapse");
        colBtn.setTextColor(0xFFFFFFFF);
        colBtn.setPadding(0, 18, 30, 18);
        colBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { expandTree(false); buildTreeRows(); treeAdapter.notifyDataSetChanged(); }
        });
        ctl.addView(ip); ctl.addView(expBtn); ctl.addView(im); ctl.addView(colBtn);
        root.addView(ctl);

        // Name Map is a BUTTON, not a file row - tap it to show the name map in the main view
        nmBtn = new TextView(this);
        nmBtn.setText("Name Map (" + parsed.names.size() + ")");
        nmBtn.setTextColor(0xFFFFFFFF);
        nmBtn.setGravity(android.view.Gravity.CENTER);
        nmBtn.setPadding(26, 20, 26, 20);
        int m8 = (int) (10 * getResources().getDisplayMetrics().density);
        LinearLayout.LayoutParams nlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        nlp.setMargins(m8, m8 / 2, m8, m8 / 2);
        nmBtn.setLayoutParams(nlp);
        nmBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                // toggle: Name Map <-> the selected file's data
                if ("namemap".equals(mode)) {
                    mode = "data";
                } else {
                    mode = "namemap"; selProp = null; selExp = null;
                }
                rebuild();
                treeDialog.dismiss();
            }
        });
        root.addView(nmBtn);
        updateNmBtn();

        treeList = new ListView(this);
        treeList.setBackgroundColor(0xFF000000);
        treeList.setDivider(null);
        // read-only values in the panel: keeps the rows tappable (no focusable child to steal the tap)
        treeAdapter = new RowAdapter(treeRows, false, true);
        treeList.setAdapter(treeAdapter);
        treeList.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            public void onItemClick(AdapterView<?> p, View v, int i, long id) {
                Row r = treeRows.get(i);
                if (r.prop != null) { selProp = r.prop; selExp = null; mode = "data"; }
                else if (r.expIndex >= 0) { selExp = parsed.exports.get(r.expIndex); selProp = null; mode = "data"; }
                if (r.expandable && !treeExpanded.contains(r.id)) treeExpanded.add(r.id);
                buildTreeRows();
                treeAdapter.notifyDataSetChanged();
                rebuild();
            }
        });
        // wrap the tree list in a horizontal scroller so it can be swiped left/right too
        android.widget.HorizontalScrollView ths = new android.widget.HorizontalScrollView(this);
        ths.setHorizontalScrollBarEnabled(true);
        int tableW = (int) (1110 * getResources().getDisplayMetrics().density);
        LinearLayout tcol = new LinearLayout(this);
        tcol.setOrientation(LinearLayout.VERTICAL);
        tcol.addView(treeList, new LinearLayout.LayoutParams(tableW, ViewGroup.LayoutParams.MATCH_PARENT));
        ths.addView(tcol, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(ths, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        treeDialog.setContentView(root);
        treeDialog.setCanceledOnTouchOutside(true);
        treeDialog.setOnDismissListener(new DialogInterface.OnDismissListener() {
            public void onDismiss(DialogInterface d) {
                // remember where we were, so reopening does not jump back to the top
                if (treeList != null) {
                    treeScrollPos = treeList.getFirstVisiblePosition();
                    View c = treeList.getChildAt(0);
                    treeScrollTop = (c == null) ? 0 : c.getTop();
                }
            }
        });
        treeDialog.show();
        Window w = treeDialog.getWindow();
        if (w != null) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            // edge-to-edge width, and full height from the bottom up - only a small
            // strip is left at the top, which is the "tap outside to close" area
            int gap = (int) (44 * dm.density);
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFFFFFFFF));
            w.getDecorView().setPadding(0, 0, 0, 0);
            w.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
            // full height top-to-bottom; full width except a small strip on the RIGHT
            // side - tap that strip to close the menu
            w.setLayout(dm.widthPixels - gap, ViewGroup.LayoutParams.MATCH_PARENT);
            android.view.WindowManager.LayoutParams lp = w.getAttributes();
            lp.x = 0; lp.y = 0;
            w.setAttributes(lp);
        }
        treeList.setSelectionFromTop(treeScrollPos, treeScrollTop);
    }

    private void buildTreeRows() {
        treeRows.clear();
        if (parsed == null) return;

        if (treeQuery != null && treeQuery.length() > 0) {
            // tree search shows ONLY file data - never the Name Map
            String q = treeQuery.toLowerCase();
            for (int i = 0; i < parsed.exports.size(); i++) {
                UEParser.Exp e = parsed.exports.get(i);
                String id = "exp" + i;
                boolean ex = treeExpanded.contains(id);
                if (!e.objectName.toLowerCase().contains(q) && !propsMatch(e.props, q)) continue;
                Row r = new Row();
                r.ind = ex ? "-" : "+"; r.icon = "\u25A6"; r.iconColor = 0xFF4A90D9;
                r.name = e.objectName + "  (" + i + ")";
                r.id = id; r.expandable = true; r.expIndex = i;
                treeRows.add(r);
                if (ex) addTreeProps(e.props, 1, id);
            }
            return;
        }

        for (int i = 0; i < parsed.exports.size(); i++) {
            UEParser.Exp e = parsed.exports.get(i);
            String id = "exp" + i;
            boolean ex = treeExpanded.contains(id);
            Row r = new Row();
            r.ind = ex ? "-" : "+";
            r.icon = "\u25A6"; r.iconColor = 0xFF4A90D9;
            r.name = e.objectName + "  (" + i + ")" + (e.props.isEmpty() ? "" : ("   \u2022 " + e.props.size()));
            r.type = "";   // only the name, no class column
            r.id = id; r.expandable = true; r.expIndex = i;
            treeRows.add(r);
            if (ex) addTreeProps(e.props, 1, id);
        }
    }

    private static boolean propsMatch(List<UEParser.Prop> props, String q) {
        for (UEParser.Prop pr : props) {
            if ((pr.name + " " + pr.type + " " + (pr.structType == null ? "" : pr.structType) + " " + pr.value).toLowerCase().contains(q)) return true;
            if (!pr.children.isEmpty() && propsMatch(pr.children, q)) return true;
        }
        return false;
    }

    private UEParser.Prop nameProp(int i) {
        UEParser.Prop p = new UEParser.Prop();
        p.name = parsed.names.get(i);
        p.type = "Name";
        p.value = parsed.names.get(i);
        p.editKind = "namemap";
        p.valueStart = parsed.nameOffsets.get(i);
        p.editSize = parsed.nameSizes.get(i);
        p.arrayIndex = i;
        return p;
    }

    private void updateNmBtn() {
        if (nmBtn != null)
            nmBtn.setBackgroundColor("namemap".equals(mode) ? 0xFF2E7D32 : 0xFF3A3A3A);
    }

    /** What the reference app shows in the Variant column. */
    private String variantOf(UEParser.Prop pr) {
        if (pr.structType != null && pr.structType.length() > 0) return pr.structType;
        if (pr.enumType != null && pr.enumType.length() > 0 && !pr.enumType.equals("None")) return pr.enumType;
        if (pr.keyType != null && pr.keyType.length() > 0)
            return pr.keyType.replace("Property", "") + " -> " + (pr.valueType == null ? "" : pr.valueType.replace("Property", ""));
        if (pr.innerType != null && pr.innerType.length() > 0) return pr.innerType.replace("Property", "");
        if ("ObjectProperty".equals(pr.type) || "InterfaceProperty".equals(pr.type)) {
            try { return Integer.toString(i32at((int) pr.valueStart)); } catch (Exception e) { return ""; }
        }
        return "";
    }

    private Row nameRow(int i) {
        Row r = new Row();
        r.ind = ""; r.icon = "\u25A6"; r.iconColor = 0xFF4A90D9;
        r.name = parsed.names.get(i);
        r.prop = nameProp(i);
        return r;
    }

    private void addTreeProps(List<UEParser.Prop> props, int depth, String path) {
        for (int i = 0; i < props.size(); i++) {
            UEParser.Prop pr = props.get(i);
            String id = path + "/" + pr.name + "#" + i;
            boolean ex = treeExpanded.contains(id);
            boolean kids = !pr.children.isEmpty();
            Row r = new Row();
            r.ind = kids ? (ex ? "-" : "+") : "";
            r.icon = glyph(pr.type); r.iconColor = glyphColor(pr.type);
            r.name = pr.name;
            r.depth = depth;
            r.type = pr.type != null ? pr.type.replace("Property", "") : "";
            r.variant = variantOf(pr);
            r.id = id; r.expandable = kids; r.prop = pr;
            treeRows.add(r);
            if (ex && kids) addTreeProps(pr.children, depth + 1, id);
        }
    }

    private void showOptions(View anchor) {
        PopupMenu m = new PopupMenu(this, anchor);
        String[] items = {"Name Map", "All Data", "Search", "Expand All", "Collapse All", "Info"};
        for (String s : items) m.getMenu().add(s);
        m.setOnMenuItemClickListener(new PopupMenu.OnMenuItemClickListener() {
            public boolean onMenuItemClick(android.view.MenuItem item) {
                String t = item.getTitle().toString();
                if (t.equals("Name Map")) { mode = "namemap"; selProp = null; selExp = null; rebuild(); }
                else if (t.equals("All Data")) { mode = "data"; selProp = null; selExp = null; treeExpanded.clear(); rebuild(); }
                else if (t.equals("Search")) findDialog();
                else if (t.equals("Expand All")) expandTree(true);
                else if (t.equals("Collapse All")) expandTree(false);
                else if (t.equals("Info")) showInfo();
                return true;
            }
        });
        m.show();
    }

    private void expandTree(boolean all) {
        if (all) {
            // expand everything: add every expandable id
            treeExpanded.clear();
            for (int i = 0; i < parsed.exports.size(); i++) {
                treeExpanded.add("exp" + i);
                expandProps(parsed.exports.get(i).props, "exp" + i);
            }
        } else treeExpanded.clear();
        toast(all ? "expanded" : "collapsed");
    }

    private void expandProps(List<UEParser.Prop> props, String path) {
        for (int i = 0; i < props.size(); i++) {
            UEParser.Prop pr = props.get(i);
            String id = path + "/" + pr.name + "#" + i;
            if (!pr.children.isEmpty()) { treeExpanded.add(id); expandProps(pr.children, id); }
        }
    }

    private void findDialog() {
        final EditText et = new EditText(this);
        et.setHint("search text");
        new AlertDialog.Builder(this).setTitle("Search").setView(et)
            .setPositiveButton("Find", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) {
                    String q = et.getText().toString().trim();
                    if (q.isEmpty()) return;
                    mode = "search"; selProp = null; selExp = null; query = q; rebuild();
                }
            }).setNegativeButton("Cancel", null).show();
    }

    private String query = null;

    private void showInfo() {
        StringBuilder s = new StringBuilder("HASEEB UASSETGUI\nAndroid port of the UAssetGUI workflow.\n");
        if (parsed != null) {
            UEParser p = parsed;
            s.append("\nEngine : UE4 ").append(p.fileVersionUE4 > 0 ? p.fileVersionUE4 : p.objectVersion);
            if (p.fileVersionUE5 > 0) s.append(" / UE5 ").append(p.fileVersionUE5);
            s.append("\nNames  : ").append(p.nameCount).append("\nImports: ").append(p.importCount)
             .append("\nExports: ").append(p.exportCount);
        }
        s.append("\n\nSaves to: /storage/emulated/0/Download/HASEEB/");
        new AlertDialog.Builder(this).setTitle("Info").setMessage(s.toString())
            .setPositiveButton("OK", null).show();
    }

    // ------------------------------------------------------------- inline editor

    private void showEditor(UEParser.Prop pr) {
        currentEdit = pr;
        tvEditName.setText(pr.name + " (" + pr.type + ")");
        etEditValue.setText(pr.value);
        editRow.setVisibility(View.VISIBLE);
        etEditValue.requestFocus();
    }

    private void hideEditor() { currentEdit = null; editRow.setVisibility(View.GONE); }

    // ------------------------------------------------------------- undo / redo

    /** Re-read a value from the bytes; keeps the Name Map list in sync too. */
    private void refreshProp(UEParser.Prop pr) {
        if (pr == null) return;
        if ("namemap".equals(pr.editKind) && pr.arrayIndex >= 0 && pr.arrayIndex < parsed.names.size()) {
            try {
                int off = (int) pr.valueStart;
                int len = i32at(off);
                int n = len > 0 ? len : 0;
                while (n > 0 && combined[off + 4 + n - 1] == 0) n--;
                String s = new String(combined, off + 4, n, "UTF-8");
                parsed.names.set(pr.arrayIndex, s);
                pr.value = s;
                return;
            } catch (Exception ex) { }
        }
        pr.value = readValue(pr);
    }

    private void undo() {
        if (undoStack.isEmpty()) { toast("nothing to undo"); return; }
        Edit e = undoStack.pop();
        if (e.oldFull != null) {
            combined = e.oldFull; uassetSize = e.oldSize;
            parsed = UEParser.parse(combined);
            redoStack.push(e); rebuild(); return;
        }
        System.arraycopy(e.oldB, 0, combined, e.off, e.oldB.length);
        refreshProp(e.prop);
        redoStack.push(e);
        rebuild();
    }

    private void redo() {
        if (redoStack.isEmpty()) { toast("nothing to redo"); return; }
        Edit e = redoStack.pop();
        if (e.newFull != null) {
            combined = e.newFull; uassetSize = e.newSize;
            parsed = UEParser.parse(combined);
            undoStack.push(e); rebuild(); return;
        }
        System.arraycopy(e.newB, 0, combined, e.off, e.newB.length);
        refreshProp(e.prop);
        undoStack.push(e);
        rebuild();
    }

    /**
     * Apply a Name Map edit. Same byte length -> written in place; a different length
     * shifts everything after the name map, so the whole asset is rebuilt and re-parsed.
     * One undo entry per edit (not one per keystroke).
     */
    private void commitName(UEParser.Prop pr, String input) {
        if (pr == null || parsed == null) return;
        String cur = input == null ? "" : input.trim();
        if (cur.length() == 0 || cur.equals(pr.value)) return;
        if (applyEditQuiet(pr, cur)) return;                 // same length: simple in-place edit
        if (pr.arrayIndex < 0 || pr.arrayIndex >= parsed.names.size()) return;
        try {
            java.util.List<String> nn = new java.util.ArrayList<String>(parsed.names);
            nn.set(pr.arrayIndex, cur);
            byte[] nb = parsed.rebuildUasset(nn);
            Edit e = new Edit();
            e.oldFull = combined; e.newFull = nb;
            e.oldSize = uassetSize;
            e.newSize = uassetSize + (nb.length - combined.length);
            combined = nb; uassetSize = e.newSize;
            parsed = UEParser.parse(combined);
            undoStack.clear(); redoStack.clear();
            undoStack.push(e);
            rebuild();
        } catch (Exception ex) {
            toast("could not change name");
            rebuild();
        }
    }

    // ------------------------------------------------------------- save

    private void saveToFolder() {
        if (combined == null) { toast("Load a file first"); return; }
        String name = fileName != null ? fileName : "edited.uasset";
        byte[] a = uassetSize > 0 ? java.util.Arrays.copyOfRange(combined, 0, uassetSize) : combined;
        byte[] e = (uassetSize > 0 && combined.length > uassetSize)
                 ? java.util.Arrays.copyOfRange(combined, uassetSize, combined.length) : null;
        boolean ok = writeToHaseeb(name, a);
        if (ok && e != null) writeToHaseeb(stripExt(name) + ".uexp", e);
        if (ok) toast("Saved to Download/HASEEB/" + name);
        else { toast("Save blocked - pick a location"); saveAsDialog(); }
    }

    private void saveAsDialog() {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/octet-stream");
        i.putExtra(Intent.EXTRA_TITLE, fileName != null ? fileName : "edited.uasset");
        startActivityForResult(i, REQ_SAVE_AS);
    }

    private boolean writeToHaseeb(String name, byte[] data) {
        try {
            File dir = new File(Environment.getExternalStorageDirectory(), "Download/HASEEB");
            if (!dir.exists()) dir.mkdirs();
            FileOutputStream fos = new FileOutputStream(new File(dir, name));
            fos.write(data); fos.flush(); fos.close();
            return true;
        } catch (Throwable t) { }
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream");
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/HASEEB");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return false;
                OutputStream os = getContentResolver().openOutputStream(uri);
                os.write(data); os.flush(); os.close();
                return true;
            } catch (Throwable t) { }
        }
        return false;
    }

    private void ensurePermissions() {
        if (Build.VERSION.SDK_INT >= 30) {
            if (!Environment.isExternalStorageManager()) {
                new AlertDialog.Builder(this)
                    .setTitle("Storage access")
                    .setMessage("Allow 'All files access' so HASEEB UASSETGUI can save\n"
                              + "edited assets into Download/HASEEB.")
                    .setPositiveButton("Open settings", new DialogInterface.OnClickListener() {
                        public void onClick(DialogInterface d, int w) {
                            try {
                                Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                                i.setData(Uri.parse("package:" + getPackageName()));
                                startActivity(i);
                            } catch (Exception e) {
                                startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                            }
                        }
                    }).setNegativeButton("Later", null).show();
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            if (checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_PERM);
        }
    }

    // ------------------------------------------------------------- open

    private void openBoth() {
        pendingUasset = null; pendingUexp = null;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(i, REQ_OPEN_BOTH);
    }

    private void pickMissing() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        startActivityForResult(i, REQ_OPEN_MORE);
    }

    private String queryName(Uri uri) {
        try {
            android.database.Cursor c = getContentResolver().query(uri, null, null, null, null);
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) { String s = c.getString(i); c.close(); return s; }
                c.close();
            }
        } catch (Exception e) { }
        return null;
    }

    private static String stripExt(String n) {
        if (n == null) return null;
        int d = n.lastIndexOf('.');
        return d > 0 ? n.substring(0, d) : n;
    }

    private static boolean isUexp(String n) { return n != null && n.toLowerCase().endsWith(".uexp"); }

    private void finishLoad(Uri ua, Uri ue) {
        String na = queryName(ua), ne = queryName(ue);
        if (na == null || ne == null) { toast("Could not read file names"); return; }
        if (!stripExt(na).equalsIgnoreCase(stripExt(ne))) {
            toast("File name mismatch please load file with same name");
            return;
        }
        try {
            byte[] a = readAll(ua);
            byte[] e = readAll(ue);
            uassetBytes = a; uexpBytes = e; fileName = na;
            uassetSize = a.length;
            combined = new byte[a.length + e.length];
            System.arraycopy(a, 0, combined, 0, a.length);
            System.arraycopy(e, 0, combined, a.length, e.length);
            parsed = UEParser.parse(combined);
            selProp = null; selExp = null; mode = "data";
            treeExpanded.clear(); undoStack.clear(); redoStack.clear();
            hideEditor();
            TextView os = (TextView) findViewById(R.id.btnOpenSave);
            os.setText("Save");
            os.setBackgroundResource(R.color.green);
            rebuild();
            toast("Loaded " + na + " + " + ne);
        } catch (Exception ex) { toast("!! " + ex.getMessage()); }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (res != RESULT_OK || data == null) return;
        try {
            if (req == REQ_OPEN_BOTH) {
                List<Uri> uris = new ArrayList<Uri>();
                android.content.ClipData clip = data.getClipData();
                if (clip != null) for (int k = 0; k < clip.getItemCount(); k++) uris.add(clip.getItemAt(k).getUri());
                else if (data.getData() != null) uris.add(data.getData());
                Uri ua = null, ue = null;
                for (Uri u : uris) { if (isUexp(queryName(u))) ue = u; else ua = u; }
                if (ua != null && ue != null) finishLoad(ua, ue);
                else if (ua != null) { pendingUasset = ua; toast("Now select the matching .uexp"); pickMissing(); }
                else if (ue != null) { pendingUexp = ue; toast("Now select the matching .uasset"); pickMissing(); }
                else toast("Select both .uasset and .uexp");
            } else if (req == REQ_OPEN_MORE) {
                if (data.getData() == null) return;
                Uri u = data.getData();
                String nm = queryName(u);
                if (pendingUasset != null) {
                    if (!isUexp(nm)) { toast("That is not a .uexp file"); return; }
                    finishLoad(pendingUasset, u);
                } else if (pendingUexp != null) {
                    if (isUexp(nm)) { toast("That is not a .uasset file"); return; }
                    finishLoad(u, pendingUexp);
                }
                pendingUasset = null; pendingUexp = null;
            } else if (req == REQ_SAVE_AS) {
                if (data.getData() == null) return;
                byte[] a = (uassetSize > 0 && combined != null)
                        ? java.util.Arrays.copyOfRange(combined, 0, uassetSize) : uassetBytes;
                OutputStream os = getContentResolver().openOutputStream(data.getData());
                os.write(a); os.flush(); os.close();
                if (uassetSize > 0 && combined != null && combined.length > uassetSize)
                    writeToHaseeb(stripExt(fileName) + ".uexp",
                            java.util.Arrays.copyOfRange(combined, uassetSize, combined.length));
                toast("Saved");
            }
        } catch (Exception e) { toast("!! " + e.getMessage()); }
    }

    private byte[] readAll(Uri uri) throws Exception {
        InputStream in = getContentResolver().openInputStream(uri);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        in.close();
        return bos.toByteArray();
    }

    // ------------------------------------------------------------- main table

    private void rebuild() {
        rows.clear();
        if (parsed == null) { adapter.notifyDataSetChanged(); return; }
        UEParser p = parsed;
        boolean nmMode = "namemap".equals(mode);
        if (nmSearch != null) nmSearch.setVisibility(nmMode ? View.VISIBLE : View.GONE);
        updateNmBtn();
        View hh = findViewById(R.id.hdrHash); if (hh != null) hh.setVisibility(nmMode ? View.GONE : View.VISIBLE);
        View hi = findViewById(R.id.hdrIcon); if (hi != null) hi.setVisibility(nmMode ? View.GONE : View.VISIBLE);
        TextView hv = (TextView) findViewById(R.id.hdrValue); if (hv != null) hv.setText(nmMode ? "Length" : "Value");
        if (p.error != null) { add("", "", p.error, null, null, null, false, null, -1); adapter.notifyDataSetChanged(); return; }

        if (mode.equals("namemap")) {
            String f = nmFilter == null ? "" : nmFilter.toLowerCase();
            for (int i = 0; i < p.names.size(); i++) {
                if (f.length() > 0 && !p.names.get(i).toLowerCase().contains(f)) continue;
                UEParser.Prop sp = nameProp(i);
                int orig = (i < p.nameSizes.size()) ? (p.nameSizes.get(i) - 5) : p.names.get(i).length();
                add("", "T", p.names.get(i), "String", "True",
                        p.names.get(i).length() + "/" + orig, false, sp, -1);
                rows.get(rows.size() - 1).namemapRow = true;
            }
            adapter.notifyDataSetChanged(); return;
        } else if (mode.equals("search") && query != null) {
            buildSearch(p);
            adapter.notifyDataSetChanged(); return;
        }

        // main screen stays EMPTY until something is picked from the menu
        if (selProp != null) {
            renderTree(selProp.children, 0, "sp");
        } else if (selExp != null) {
            if (selExp.props.isEmpty()) {
                // no tagged properties - show empty like the reference app (no raw hex)
                add("", "", "(no properties)", null, null, null, false, null, -1);
            } else {
                renderTree(selExp.props, 0, "se" + parsed.exports.indexOf(selExp));
            }
        }
        adapter.notifyDataSetChanged();
    }

    /** Render a subtree with indentation - every level steps the data forward. */
    private void renderTree(List<UEParser.Prop> props, int depth, String path) {
        for (int i = 0; i < props.size(); i++) {
            UEParser.Prop pr = props.get(i);
            String id = path + "/" + pr.name + "#" + i;
            boolean kids = !pr.children.isEmpty();
            boolean ex = treeExpanded.contains(id);
            String type = pr.type != null ? pr.type.replace("Property", "") : "";
            add(kids ? (ex ? "-" : "+") : "", glyph(pr.type),
                pr.name, type,
                variantOf(pr),
                kids ? ("(" + pr.children.size() + ")") : pr.value,
                kids, pr, -1);
            rows.get(rows.size() - 1).id = id;
            rows.get(rows.size() - 1).depth = depth;
            if (ex && kids) renderTree(pr.children, depth + 1, id);
        }
    }

    private void buildSearch(UEParser p) {
        String q = query.toLowerCase();
        int n = 0;
        for (int i = 0; i < p.names.size(); i++)
            if (p.names.get(i).toLowerCase().contains(q)) {
                add(Integer.toString(n++), "T", p.names.get(i), "Name", null, null, false, null, -1);
            }
        for (int i = 0; i < p.exports.size(); i++) {
            UEParser.Exp e = p.exports.get(i);
            if (e.objectName.toLowerCase().contains(q))
                add(Integer.toString(n++), "\u25A6", e.objectName, "Export", className(p, e.classIndex), null, true, null, i);
            n = walk(e.props, "", q, n);
        }
    }

    private int walk(List<UEParser.Prop> props, String path, String q, int n) {
        for (UEParser.Prop pr : props) {
            String full = path + pr.name;
            if ((pr.name + " " + pr.type + " " + (pr.structType == null ? "" : pr.structType) + " " + pr.value).toLowerCase().contains(q)) {
                add(Integer.toString(n++), glyph(pr.type), full,
                    pr.type != null ? pr.type.replace("Property", "") : "", pr.structType, pr.value, !pr.children.isEmpty(), pr, -1);
            }
            if (!pr.children.isEmpty()) n = walk(pr.children, full + " > ", q, n);
        }
        return n;
    }

    private void add(String ind, String icon, CharSequence name, CharSequence type, CharSequence variant,
                     CharSequence value, boolean expandable, UEParser.Prop prop, int expIndex) {
        Row r = new Row();
        r.ind = ind; r.icon = icon; r.iconColor = glyphColor(prop != null ? prop.type : null);
        r.name = name; r.type = type; r.variant = variant; r.value = value;
        r.expandable = expandable; r.prop = prop; r.expIndex = expIndex;
        r.id = name != null ? name.toString() : "";
        rows.add(r);
    }

    private float stepCache = -1f;

    /** Width of one tree step (a │ plus spaces), measured from the actual monospace font. */
    private float stepWidth() {
        if (stepCache < 0) {
            android.text.TextPaint tp = new android.text.TextPaint();
            tp.setTypeface(android.graphics.Typeface.MONOSPACE);
            tp.setTextSize(android.util.TypedValue.applyDimension(
                    android.util.TypedValue.COMPLEX_UNIT_SP, 12, getResources().getDisplayMetrics()));
            stepCache = tp.measureText("\u2502   ");
        }
        return stepCache;
    }

    private float nameBasePx() {
        return android.util.TypedValue.applyDimension(
                android.util.TypedValue.COMPLEX_UNIT_DIP, 560, getResources().getDisplayMetrics());
    }

    private static String indent(int depth) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < depth; i++) s.append("\u2502      ");
        return s.toString();
    }

    private static String className(UEParser p, int classIndex) {
        if (classIndex < 0) {
            int i = -classIndex - 1;
            if (i >= 0 && i < p.imports.size()) return p.imports.get(i).className;
        } else if (classIndex > 0) {
            int i = classIndex - 1;
            if (i >= 0 && i < p.exports.size()) return p.exports.get(i).objectName;
        }
        return "";
    }

    /** Real icon for a property type (PNGs in res/drawable). */
    static int iconRes(String type) {
        if (type == null) return R.drawable.ic_doc;
        if (type.equals("StructProperty")) return R.drawable.ic_struct;
        if (type.equals("ArrayProperty") || type.equals("MapProperty") || type.equals("SetProperty")) return R.drawable.ic_array;
        if (type.equals("ObjectProperty") || type.equals("InterfaceProperty")) return R.drawable.ic_object;
        if (type.equals("BoolProperty")) return R.drawable.ic_bool;
        if (type.equals("StrProperty") || type.equals("NameProperty")) return R.drawable.ic_text;
        if (type.equals("IntProperty") || type.equals("FloatProperty") || type.equals("DoubleProperty")) return R.drawable.ic_num;
        return R.drawable.ic_doc;
    }

    static String glyph(String type) {
        if (type == null) return "";
        if (type.equals("StructProperty")) return "\u25A6";
        if (type.equals("ArrayProperty") || type.equals("MapProperty") || type.equals("SetProperty")) return "\u2261";
        if (type.equals("ObjectProperty") || type.equals("InterfaceProperty")) return "\u25C6";
        if (type.equals("BoolProperty")) return "\u25D1";
        if (type.equals("StrProperty") || type.equals("NameProperty")) return "T";
        if (type.equals("IntProperty") || type.equals("FloatProperty") || type.equals("DoubleProperty")) return "\u2022";
        return "\u25AA";
    }

    static int glyphColor(String type) {
        if (type == null) return 0xFFAAAAAA;
        if (type.equals("ArrayProperty") || type.equals("MapProperty") || type.equals("SetProperty")) return 0xFFD9534F;
        if (type.equals("StructProperty") || type.equals("ObjectProperty") || type.equals("InterfaceProperty")) return 0xFF4A90D9;
        return 0xFFAAAAAA;
    }

    private class RowAdapter extends ArrayAdapter<Row> {
        boolean allowEdit = true;
        boolean isTree = false;
        RowAdapter(List<Row> data) { super(MainActivity.this, 0, data); }
        RowAdapter(List<Row> data, boolean allowEdit) { super(MainActivity.this, 0, data); this.allowEdit = allowEdit; }
        RowAdapter(List<Row> data, boolean allowEdit, boolean isTree) { super(MainActivity.this, 0, data); this.allowEdit = allowEdit; this.isTree = isTree; }
        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            final Row r = getItem(position);
            boolean nmRow = r != null && r.namemapRow;
            View v = convertView;
            Object vtag = (v == null) ? null : v.getTag();
            boolean reuse = (vtag instanceof Boolean) && (((Boolean) vtag).booleanValue() == nmRow);
            if (!reuse) {
                // Name Map rows use their own layout so the name stays editable;
                // normal rows use plain TextViews so a row tap always reaches the list.
                v = LayoutInflater.from(MainActivity.this).inflate(
                        nmRow ? R.layout.row_nm : R.layout.row, parent, false);
                v.setTag(Boolean.valueOf(nmRow));
                if (nmRow) {
                    final EditText nmw = (EditText) v.findViewById(R.id.tvName);
                    // commit once when the edit is finished, so Undo reverts the whole name
                    nmw.setOnEditorActionListener(new TextView.OnEditorActionListener() {
                        public boolean onEditorAction(TextView tv, int actionId, android.view.KeyEvent e2) {
                            commitName((UEParser.Prop) tv.getTag(), tv.getText().toString());
                            return true;
                        }
                    });
                    nmw.setOnFocusChangeListener(new View.OnFocusChangeListener() {
                        public void onFocusChange(View vv, boolean hasFocus) {
                            if (hasFocus) return;
                            commitName((UEParser.Prop) vv.getTag(), ((EditText) vv).getText().toString());
                        }
                    });
                } else {
                    final EditText ev = (EditText) v.findViewById(R.id.etValue);
                    // every keystroke is committed straight away, so Undo/Redo always has the edit
                    ev.addTextChangedListener(new android.text.TextWatcher() {
                        public void beforeTextChanged(CharSequence s, int a, int b2, int c) { }
                        public void onTextChanged(CharSequence s, int a, int b2, int c) {
                            UEParser.Prop p2 = (UEParser.Prop) ev.getTag();
                            if (p2 == null) return;
                            String t = s.toString();
                            if (t.equals(p2.value)) return;
                            applyEditQuiet(p2, t);
                        }
                        public void afterTextChanged(android.text.Editable s) { }
                    });
                    ev.setOnEditorActionListener(new TextView.OnEditorActionListener() {
                        public boolean onEditorAction(TextView tv, int actionId, android.view.KeyEvent e2) {
                            UEParser.Prop p2 = (UEParser.Prop) tv.getTag();
                            if (p2 != null && !tv.getText().toString().equals(p2.value))
                                applyEditQuiet(p2, tv.getText().toString());
                            return true;
                        }
                    });
                }
            }

            if (nmRow) {
                EditText ne = (EditText) v.findViewById(R.id.tvName);
                ne.setTag(null);
                String wantN = (r.name == null) ? "" : r.name.toString();
                if (!ne.getText().toString().equals(wantN)) ne.setText(wantN);   // never clobber a live edit
                ne.setTag(r.prop);
                ((TextView) v.findViewById(R.id.tvType)).setText(r.type);
                ((TextView) v.findViewById(R.id.tvVar)).setText(r.variant);
                ((TextView) v.findViewById(R.id.tvValue)).setText(r.value);
                v.setOnClickListener(null);
                return v;
            }

            // step the +/− and the icon forward with the depth; the Name column shrinks by
            // the same amount so Type / Variant / Value stay aligned with the header
            View pad = v.findViewById(R.id.tvPad);
            int dep = Math.max(0, r.depth);
            float pw = dep * stepWidth();
            ViewGroup.LayoutParams plp = pad.getLayoutParams();
            plp.width = (int) pw;
            pad.setLayoutParams(plp);
            if (pad instanceof TextView) {
                StringBuilder g = new StringBuilder();
                for (int k = 0; k < dep; k++) g.append("\u2502   ");
                ((TextView) pad).setText(g.toString());
            }
            TextView nameV = (TextView) v.findViewById(R.id.tvName);
            ViewGroup.LayoutParams nlp = nameV.getLayoutParams();
            nlp.width = (int) Math.max(80, nameBasePx() - pw);
            nameV.setLayoutParams(nlp);

            // a direct click listener on the row: works even when a cell holds an EditText
            v.setOnClickListener(new View.OnClickListener() {
                public void onClick(View vv) {
                    if (isTree) {
                        if (r.prop != null) { selProp = r.prop; selExp = null; mode = "data"; }
                        else if (r.expIndex >= 0) { selExp = parsed.exports.get(r.expIndex); selProp = null; mode = "data"; }
                        else return;
                        rebuild();
                        if (treeDialog != null) treeDialog.dismiss();
                    } else {
                        if (r.expandable) {
                            if (treeExpanded.contains(r.id)) treeExpanded.remove(r.id); else treeExpanded.add(r.id);
                            rebuild();
                        } else if (r.expIndex >= 0) {
                            selExp = parsed.exports.get(r.expIndex); selProp = null; mode = "data";
                            rebuild();
                        }
                    }
                }
            });
            TextView ind = (TextView) v.findViewById(R.id.tvInd);
            ind.setText(r.ind);
            if (isTree && r.expandable) {
                ind.setOnClickListener(new View.OnClickListener() {
                    public void onClick(View vv) {
                        if (treeExpanded.contains(r.id)) treeExpanded.remove(r.id); else treeExpanded.add(r.id);
                        buildTreeRows();
                        notifyDataSetChanged();
                    }
                });
            } else {
                ind.setOnClickListener(null);
            }
            ImageView iv = (ImageView) v.findViewById(R.id.ivIcon);
            iv.setImageResource(iconRes(r.prop != null ? r.prop.type : null));
            ((TextView) v.findViewById(R.id.tvName)).setText(r.name);
            ((TextView) v.findViewById(R.id.tvType)).setText(r.type);
            ((TextView) v.findViewById(R.id.tvVar)).setText(r.variant);
            EditText et = (EditText) v.findViewById(R.id.etValue);
            final UEParser.Prop pp = r.prop;
            boolean editable = pp != null && pp.editKind != null && !r.expandable && !r.namemapRow
                    && (allowEdit || "namemap".equals(pp.editKind));
            et.setTag(null);                       // stop the watcher while we swap the text
            String wantV = (r.value == null) ? "" : r.value.toString();
            if (!et.getText().toString().equals(wantV)) et.setText(wantV);   // never clobber a live edit
            et.setVisibility(wantV.length() == 0 ? View.GONE : View.VISIBLE);
            if (editable) {
                et.setFocusable(true);
                et.setFocusableInTouchMode(true);
                et.setInputType(android.text.InputType.TYPE_CLASS_TEXT);
                et.setTextColor(0xFFFFFFFF);
            } else {
                et.setFocusable(false);
                et.setFocusableInTouchMode(false);
                et.setInputType(android.text.InputType.TYPE_NULL);
                et.setTextColor(0xFFBBBBBB);
            }
            et.setTag(editable ? pp : null);
            return v;
        }
    }

    // ------------------------------------------------------------- edit

    private void applyEdit(UEParser.Prop pr, String input) {
        if (applyEditQuiet(pr, input)) { hideEditor(); rebuild(); toast("updated " + pr.name); }
    }

    /** Write the value in place, remember it for undo/redo, but do not touch the list. */
    private boolean applyEditQuiet(UEParser.Prop pr, String input) {
        try {
            byte[] d = combined;
            int off = (int) pr.valueStart;
            int size = pr.editSize > 0 ? pr.editSize : 4;
            if (off < 0 || off + size > d.length) return false;
            Edit e = new Edit();
            e.off = off; e.oldB = new byte[size];
            System.arraycopy(d, off, e.oldB, 0, size);

            if ("int".equals(pr.editKind)) putI32(d, off, Integer.parseInt(input.trim()));
            else if ("float".equals(pr.editKind)) putI32(d, off, Float.floatToIntBits(Float.parseFloat(input.trim())));
            else if ("bool".equals(pr.editKind)) { String s = input.trim().toLowerCase(); d[off] = (byte) ((s.equals("true") || s.equals("1")) ? 1 : 0); }
            else if ("byte".equals(pr.editKind)) d[off] = (byte) (Integer.parseInt(input.trim()) & 0xff);
            else if ("name".equals(pr.editKind)) {
                int idx = parsed.names.indexOf(input.trim());
                if (idx < 0) { return false; }
                putI32(d, off, idx);
            } else if ("str".equals(pr.editKind)) {
                byte[] nb = input.getBytes("UTF-8");
                if (nb.length + 1 != pr.editSize) { return false; }
                System.arraycopy(nb, 0, d, off + 4, nb.length);
                d[off + 4 + nb.length] = 0;
            } else if ("namemap".equals(pr.editKind)) {
                byte[] nb = input.getBytes("UTF-8");
                if (4 + nb.length + 1 != pr.editSize) { return false; }
                putI32(d, off, nb.length + 1);
                System.arraycopy(nb, 0, d, off + 4, nb.length);
                d[off + 4 + nb.length] = 0;
                if (pr.arrayIndex >= 0 && pr.arrayIndex < parsed.names.size())
                    parsed.names.set(pr.arrayIndex, input.trim());
            } else { return false; }

            e.newB = new byte[size];
            System.arraycopy(d, off, e.newB, 0, size);
            e.prop = pr;
            undoStack.push(e); redoStack.clear();
            pr.value = readValue(pr);
            return true;
        } catch (Exception ex) { return false; }
    }

    private int i32at(int o) {
        return (combined[o] & 0xff) | ((combined[o + 1] & 0xff) << 8)
             | ((combined[o + 2] & 0xff) << 16) | ((combined[o + 3] & 0xff) << 24);
    }

    /** Re-read the current value of a property straight from the bytes. */
    private String readValue(UEParser.Prop pr) {
        try {
            int off = (int) pr.valueStart;
            if ("int".equals(pr.editKind)) return Integer.toString(i32at(off));
            if ("float".equals(pr.editKind)) return Float.toString(Float.intBitsToFloat(i32at(off)));
            if ("bool".equals(pr.editKind)) return combined[off] != 0 ? "true" : "false";
            if ("byte".equals(pr.editKind)) return Integer.toString(combined[off] & 0xff);
            if ("name".equals(pr.editKind)) {
                int i = i32at(off);
                return (i >= 0 && i < parsed.names.size()) ? parsed.names.get(i) : ("?" + i);
            }
            if ("str".equals(pr.editKind) || "namemap".equals(pr.editKind)) {
                int len = i32at(off);
                if (len > 0) {
                    int n = len;
                    while (n > 0 && combined[off + 4 + n - 1] == 0) n--;
                    return new String(combined, off + 4, n, "UTF-8");
                }
            }
        } catch (Exception e) { }
        return pr.value;
    }

    private static void putI32(byte[] d, int o, int v) {
        d[o] = (byte) v; d[o + 1] = (byte) (v >> 8); d[o + 2] = (byte) (v >> 16); d[o + 3] = (byte) (v >> 24);
    }

    private void toast(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }
}
