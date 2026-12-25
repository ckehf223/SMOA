import { paths, programIcons } from '../../lib/iconPaths';

export const Icon = ({ name }: { name: string }) => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={paths[name] || paths.file} /></svg>
);
export const ProgramIcon = ({ id }: { id: string }) => <Icon name={programIcons[id] || 'file'} />;
