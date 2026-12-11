import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import {
  Alignment,
  BlockQuote,
  Bold,
  Code,
  CodeBlock,
  ClassicEditor,
  EditorConfig,
  Essentials,
  FontBackgroundColor,
  FontColor,
  FontSize,
  Heading,
  Highlight,
  HorizontalLine,
  Image,
  ImageCaption,
  ImageResize,
  ImageStyle,
  ImageToolbar,
  ImageUpload,
  Indent,
  IndentBlock,
  Italic,
  Link,
  LinkImage,
  List,
  ListProperties,
  Paragraph,
  PictureEditing,
  RemoveFormat,
  Strikethrough,
  Table,
  TableCellProperties,
  TableProperties,
  TableToolbar,
  TodoList,
  Underline,
  Undo
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';
// Vietnamese tooltips and labels of the editor (its own buttons, dialogs and the typing area's screen-reader name)
import viTranslations from 'ckeditor5/translations/vi.js';
import { uploadAdminImage, uploadDirectToCloudinary } from '@/lib/api/uploads';
import { notify } from '@/components/admin/common/notify';

type PostRichTextEditorProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  // The page's own sticky header: the toolbar sticks right under it (at the top of the scroll area when not given)
  stickyHeaderRef?: RefObject<HTMLElement | null>;
  // id of the typing area, so a "missing content" error can bring it into view and put the cursor in it
  id?: string;
  // Red frame when the content has an error; amber when it changed since the last save
  invalid?: boolean;
  changed?: boolean;
};

// Editor frame: card look + toolbar buttons of one size/radius, blue when active (same as the admin buttons).
// The typing area itself (height, padding, text size) and the "more tools" panel are styled in global.css under
// .post-editor-scroll: their CKEditor class names hold "__", which Tailwind reads as spaces in an arbitrary variant.
const EDITOR_FRAME_CLASS = [
  'post-editor-scroll rounded-xl border bg-white shadow-sm transition-colors',
  // Frame
  '[&_.ck.ck-editor]:border-0',
  '[&_.ck-content_.image>img]:rounded-xl [&_.ck-content_.image>img]:max-w-full [&_.ck-content_.image>img]:h-auto',
  // Toolbar bar
  '[&_.ck.ck-top_.ck-sticky-panel_.ck-toolbar]:border-0',
  '[&_.ck.ck-toolbar]:border-0 [&_.ck.ck-toolbar]:border-b [&_.ck.ck-toolbar]:border-slate-200 [&_.ck.ck-toolbar]:bg-slate-50',
  '[&_.ck.ck-toolbar]:p-1.5 [&_.ck.ck-toolbar]:rounded-t-xl',
  // Toolbar buttons: same height, radius and text colour
  '[&_.ck.ck-toolbar_.ck-button]:min-h-8 [&_.ck.ck-toolbar_.ck-button]:rounded-lg',
  '[&_.ck.ck-toolbar_.ck-button]:text-slate-600',
  '[&_.ck.ck-toolbar_.ck-button:not(.ck-disabled):hover]:bg-slate-200/70',
  // Active state: blue
  '[&_.ck.ck-toolbar_.ck-button.ck-on]:bg-blue-50 [&_.ck.ck-toolbar_.ck-button.ck-on]:text-blue-700',
  '[&_.ck.ck-toolbar_.ck-button.ck-on:not(.ck-disabled):hover]:bg-blue-100',
  // Separators
  '[&_.ck.ck-toolbar__separator]:bg-slate-300',
  // CKEditor buttons use huge z-indexes and showed through the page's sticky header (z-10): confine the editor to its own stacking context
  'relative z-0 isolate',
  // CKEditor's own sticky panel works against the window and slid under the page header: keep it in the flow.
  // The toolbar sticks with CSS instead (.post-editor-scroll .ck-editor__top in global.css, under --post-editor-toolbar-top).
  '[&_.ck-sticky-panel__content]:!static [&_.ck-sticky-panel__content]:!w-auto [&_.ck-sticky-panel__content]:!m-0 [&_.ck-sticky-panel__placeholder]:!hidden'
].join(' ');

// Border of the frame: red on an error, amber when changed since the last save, blue while typing
function editor_border_class(invalid?: boolean, changed?: boolean) {
  if (invalid) return 'border-red-400 ring-1 ring-red-400';
  if (changed) return 'border-amber-500 ring-1 ring-amber-500';
  return 'border-slate-200 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20';
}

// View only (the post is not being edited): the toolbar buttons would do nothing, so the bar is hidden and the frame
// shows the content alone. Edit mode keeps the toolbar, sticky under the page header. The selector names the sticky
// panel (the only child of .ck-editor__top): Tailwind reads "_" in an arbitrary variant as a space, so a class with
// "__" such as ck-editor__top cannot be named here.
const VIEW_ONLY_FRAME_CLASS = '[&_.ck-sticky-panel]:!hidden';

function normalizeInitialContent(value?: string) {
  if (!value) return '';
  if (/<\/?[a-z][\s\S]*>/i.test(value)) return value;

  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br />');
}

class CloudinaryUploadAdapter {
  private loader: any;

  constructor(loader: any) {
    this.loader = loader;
  }

  async upload() {
    const file = await this.loader.file;
    const result = await uploadDirectToCloudinary(file, 'posts');

    return {
      default: result.url
    };
  }

  abort() {
    return;
  }
}

function cloudinaryUploadPlugin(editor: any) {
  editor.plugins.get('FileRepository').createUploadAdapter = (loader: any) => {
    return new CloudinaryUploadAdapter(loader);
  };
}

// Where the page's sticky header ends, measured from where it sticks: its height plus its own "top" (negative when
// the header sticks over the page padding). Kept up to date when the header wraps or the screen size changes.
export function useStickyHeaderHeight(stickyHeaderRef?: RefObject<HTMLElement | null>) {
  const [headerHeight, setHeaderHeight] = useState(0);

  useEffect(() => {
    const header = stickyHeaderRef?.current;
    if (!header) return;

    const measureHeader = () => {
      const stickyTop = parseFloat(getComputedStyle(header).top) || 0;
      setHeaderHeight(header.offsetHeight + stickyTop);
    };
    measureHeader();
    window.addEventListener('resize', measureHeader);
    const headerObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureHeader);
    headerObserver?.observe(header);
    return () => {
      window.removeEventListener('resize', measureHeader);
      headerObserver?.disconnect();
    };
  }, [stickyHeaderRef]);

  return headerHeight;
}

export function PostRichTextEditor({ value, onChange, disabled, stickyHeaderRef, id, invalid, changed }: PostRichTextEditorProps) {
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const editorRef = useRef<any>(null);
  const isLocal = typeof window !== 'undefined' && window.location.hostname === 'localhost';
  const stickyHeaderHeight = useStickyHeaderHeight(stickyHeaderRef);
  const frameStyle = { '--post-editor-toolbar-top': `${stickyHeaderHeight}px` } as CSSProperties;

  const editorConfig = useMemo<EditorConfig>(
    () => ({
      licenseKey: 'GPL',
      language: 'vi',
      translations: [viTranslations],
      plugins: [
        Essentials,
        Paragraph,
        Heading,
        Alignment,
        Bold,
        Italic,
        Strikethrough,
        Underline,
        Code,
        Link,
        LinkImage,
        List,
        ListProperties,
        TodoList,
        Indent,
        IndentBlock,
        BlockQuote,
        HorizontalLine,
        Highlight,
        FontSize,
        FontColor,
        FontBackgroundColor,
        RemoveFormat,
        CodeBlock,
        Image,
        ImageToolbar,
        ImageCaption,
        ImageStyle,
        ImageResize,
        ImageUpload,
        PictureEditing,
        Table,
        TableToolbar,
        TableProperties,
        TableCellProperties,
        Undo
      ],
      toolbar: {
        // Wrap onto several rows instead of hiding buttons behind CKEditor's own "..." menu (that menu overflowed the editor)
        shouldNotGroupWhenFull: true,
        // One row of the tools a news post needs (it fits the editor at 1366px); the others sit in the "⋮" group
        items: [
          'undo',
          'redo',
          '|',
          'heading',
          '|',
          'bold',
          'italic',
          'underline',
          '|',
          'link',
          'bulletedList',
          'numberedList',
          '|',
          'uploadImage',
          '|',
          {
            label: 'Thêm công cụ',
            tooltip: 'Thêm công cụ',
            icon: 'threeVerticalDots',
            items: [
              'fontColor',
              'alignment',
              'insertTable',
              '|',
              'fontSize',
              'fontBackgroundColor',
              'highlight',
              'strikethrough',
              'removeFormat',
              '|',
              'blockQuote',
              'horizontalLine',
              'todoList',
              'outdent',
              'indent',
              '|',
              'code',
              'codeBlock'
            ]
          }
        ]
      },
      heading: {
        options: [
          {
            model: 'paragraph',
            title: 'Đoạn văn',
            class: 'ck-heading_paragraph'
          },
          {
            model: 'heading2',
            view: 'h2',
            title: 'Tiêu đề',
            class: 'ck-heading_heading2'
          },
          {
            model: 'heading3',
            view: 'h3',
            title: 'Tiêu đề phụ',
            class: 'ck-heading_heading3'
          }
        ]
      },
      alignment: {
        options: ['left', 'center', 'right', 'justify']
      },
      list: {
        properties: {
          styles: true,
          startIndex: true,
          reversed: true
        }
      },
      image: {
        styles: ['inline', 'block', 'side', 'alignLeft', 'alignCenter', 'alignRight'] as any,
        toolbar: [
          'imageTextAlternative',
          'toggleImageCaption',
          'linkImage',
          '|',
          'imageStyle:alignLeft',
          'imageStyle:alignCenter',
          'imageStyle:alignRight',
          '|',
          'imageStyle:inline',
          'imageStyle:block',
          'imageStyle:side',
          '|',
          'resizeImage'
        ]
      },
      table: {
        contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells', '|', 'tableProperties', 'tableCellProperties']
      },
      extraPlugins: [cloudinaryUploadPlugin]
    }),
    []
  );

  useEffect(() => {
    if (editorRef.current) {
      const currentData = editorRef.current.getData();
      const nextValue = normalizeInitialContent(value);
      if (currentData !== nextValue) {
        editorRef.current.setData(nextValue);
      }
    }
  }, [value]);

  return (
    <div>
      <div
        className={`${EDITOR_FRAME_CLASS} ${editor_border_class(invalid, changed)} ${disabled ? VIEW_ONLY_FRAME_CLASS : ''}`}
        style={frameStyle}
      >
        <CKEditor
          editor={ClassicEditor}
          disabled={disabled}
          data={normalizeInitialContent(value)}
          config={editorConfig}
          onReady={(editor) => {
            editorRef.current = editor;
            // The typing area gets the id (and a tabindex, so the error helper may put the cursor in it)
            const editable = editor.ui.view.editable.element;
            if (editable && id) {
              editable.id = id;
              editable.tabIndex = 0;
            }
            const fileRepository = editor.plugins.get('FileRepository');
            const originalCreateUploadAdapter = fileRepository.createUploadAdapter.bind(fileRepository);

            fileRepository.createUploadAdapter = (loader: any) => {
              setIsUploadingImage(true);
              const adapter = originalCreateUploadAdapter(loader);
              const originalUpload = adapter.upload.bind(adapter);

              adapter.upload = async () => {
                try {
                  const result = await originalUpload();
                  notify.success('Đã chèn ảnh vào nội dung');
                  return result;
                } catch (error: any) {
                  notify.error(error, 'Không thể tải ảnh lên');
                  throw error;
                } finally {
                  setIsUploadingImage(false);
                }
              };

              return adapter;
            };
          }}
          onChange={(_, editor) => {
            const data = editor.getData();
            onChange(data);
          }}
        />
      </div>
      <p className="mt-1 min-h-4 text-xs text-slate-500">
        {isUploadingImage ? (isLocal ? 'Đang tải ảnh lên máy chủ (local)...' : 'Đang tải ảnh lên...') : ''}
      </p>
    </div>
  );
}
