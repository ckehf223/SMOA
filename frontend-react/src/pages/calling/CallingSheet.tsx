import { Page } from '../../components/layout/Page';
import { useProgram } from '../../hooks/useSession';
import { NotionSheet, PlainSheet } from './sheet/Sheet';

/** 콜링시트와 노션형 콜링시트. 권한은 메뉴별로 확인하고 자료는 함께 쓴다. */
export default function CallingSheet() {
  const { programId } = useProgram();
  return <Page>{programId === 'callingSheetNotion' ? <NotionSheet /> : <PlainSheet />}</Page>;
}
