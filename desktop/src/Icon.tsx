// Framework7 Icons (MIT), drawn to match Apple's symbols, which may only be used on Apple's systems.
const files = import.meta.glob<string>(
  '/node_modules/framework7-icons/svg/{house_fill,search,clock_fill,heart,heart_fill,folder_fill,music_note_list,music_note,gear_alt_fill,plus,play_fill,pause_fill,forward_fill,backward_fill,shuffle,repeat,repeat_1,quote_bubble_fill,ellipsis,moon_fill,chevron_down,chevron_left,chevron_right,trash,xmark,minus,speaker_fill,speaker_3_fill,text_insert,text_append,person_fill,square_stack_fill,arrow_up,arrow_down,arrow_2_circlepath,line_horizontal_3,globe,logo_github,logo_linkedin,gift_fill,keyboard,lock_fill,doc_text_fill,question_circle_fill,waveform_path_ecg,arrow_up_right,checkmark,plus_circle,xmark_circle_fill,star_fill,person_crop_circle_fill,arrow_down_circle,arrow_down_circle_fill,arrow_up_circle_fill,arrow_uturn_left,chart_bar_fill,checkmark_circle_fill,circle_lefthalf_fill,floppy_disk,info_circle_fill,infinite,slider_horizontal_3,speaker_2_fill,wifi,hifispeaker_fill,headphones,rectangle_on_rectangle,arrow_up_left_arrow_down_right,bell_fill,square_arrow_down,music_albums_fill,eye_slash_fill,viewfinder,arrow_down_right_arrow_up_left,textformat}.svg',
  { query: '?raw', import: 'default', eager: true },
);

const paths = new Map(
  Object.entries(files).map(([file, svg]) => [
    file.slice(file.lastIndexOf('/') + 1, -4),
    svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>')),
  ]),
);

/** These point along the line of reading, so they turn around with it. */
const TURNS = /^(chevron_(left|right)|arrow_up_right|arrow_uturn_left|text_insert|text_append|quote_bubble_fill|speaker_\w*fill)$/;

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      className={TURNS.test(name) ? 'icon turns' : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 56 56"
      fill="currentColor"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: paths.get(name) ?? '' }}
    />
  );
}
